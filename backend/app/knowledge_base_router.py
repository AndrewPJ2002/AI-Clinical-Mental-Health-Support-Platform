from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session
from app.knowledge_base import KNOWLEDGE_BASE_DIR
from app.admin.router import require_admin
from app.database import get_db
from app.db_tables import KnowledgeChunk, User
from app.load_kb import EXCLUDED_FILES, KB_DIR, chunk_text, sync_knowledge_base
from app.retr_aug_gen import create_embedding
from fastapi import UploadFile
from fastapi import File
from fastapi import Form

router = APIRouter(
    prefix="/knowledge-base",
    tags=["Knowledge Base"],
    dependencies=[Depends(require_admin)],
)


MAX_UPLOAD_BYTES = 2 * 1024 * 1024


def _category_directory(category: str) -> Path:
    import re

    if not isinstance(category, str) or not re.fullmatch(r"[a-z0-9_-]{1,50}", category):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid knowledge-base category.",
        )

    base = KNOWLEDGE_BASE_DIR.resolve()
    directory = base if category == "overview" else (base / category).resolve()

    if directory != base and base not in directory.parents:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid knowledge-base category.",
        )

    return directory


def _category_document_path(
    category: str,
    filename: str,
    *,
    must_exist: bool = True,
) -> Path:
    import re

    if (
        not isinstance(filename, str)
        or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]{0,119}\.md", filename)
        or filename in EXCLUDED_FILES
        or Path(filename).name != filename
    ):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Knowledge-base document not found.",
        )

    directory = _category_directory(category)
    path = (directory / filename).resolve()

    if path.parent != directory.resolve():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Knowledge-base document not found.",
        )

    if must_exist and not path.is_file():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Knowledge-base document not found.",
        )

    return path


def _filename_in_use(filename: str, except_path: Path | None = None) -> bool:
    """Filenames must be globally unique because indexed chunks store filenames only."""
    excluded_path = except_path.resolve() if except_path else None

    return any(
        candidate.resolve() != excluded_path
        for candidate in KB_DIR.rglob(filename)
        if candidate.is_file() and candidate.name == filename
    )


def _sync_file_change(
    db: Session,
    document_path: Path,
    previous_content: bytes | None,
) -> dict[str, int]:
    """Sync embeddings and restore the filesystem if indexing fails."""
    try:
        return sync_knowledge_base(db)
    except Exception as exc:
        db.rollback()
        try:
            if previous_content is None:
                document_path.unlink(missing_ok=True)
            else:
                document_path.write_bytes(previous_content)
        except OSError as restore_exc:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Knowledge-base indexing failed and the document could not be restored.",
            ) from restore_exc

        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Knowledge-base index could not be updated; the document change was rolled back.",
        ) from exc


class KnowledgeDocumentCreate(BaseModel):
    category: str
    filename: str
    content: str

class KnowledgeDocumentUpdate(BaseModel):
    content: str = Field(min_length=1, max_length=100_000)


class RetrievalTestRequest(BaseModel):
    query: str = Field(min_length=1, max_length=2_000)


def _get_document_path(filename: str) -> Path:
    if (
        not filename.endswith(".md")
        or filename in EXCLUDED_FILES
        or Path(filename).name != filename
    ):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Knowledge-base document not found.",
        )

    document_path = (KB_DIR / filename).resolve()

    if document_path.parent != KB_DIR.resolve() or not document_path.is_file():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Knowledge-base document not found.",
        )

    return document_path


@router.put("/document/{category}/{filename}")
def update_knowledge_document(
    category: str,
    filename: str,
    payload: KnowledgeDocumentUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_admin),
):
    document_path = _category_document_path(category, filename)

    if not payload.content.strip():
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Knowledge-base document content cannot be empty.",
        )

    if _filename_in_use(filename, except_path=document_path):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Another knowledge-base category already uses that filename.",
        )

    try:
        previous_content = document_path.read_bytes()
    except OSError as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Knowledge-base document could not be read before updating.",
        ) from exc

    try:
        document_path.write_text(payload.content, encoding="utf-8")
    except OSError as exc:
        try:
            document_path.write_bytes(previous_content)
        except OSError as restore_exc:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Document save failed and the original could not be restored.",
            ) from restore_exc
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Knowledge-base document could not be saved.",
        ) from exc

    _sync_file_change(db, document_path, previous_content)

    return {
        "filename": filename,
        "updated": True,
        "chunk_count": len(set(chunk_text(payload.content))),
    }


@router.post("/test")
def test_knowledge_retrieval(
    payload: RetrievalTestRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_admin),
):
    query = payload.query.strip()
    if not query:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Retrieval query cannot be empty.",
        )

    try:
        query_embedding = create_embedding(query)
        chunks = (
            db.query(KnowledgeChunk)
            .order_by(
                KnowledgeChunk.embedding.cosine_distance(query_embedding)
            )
            .limit(10)
            .all()
        )
    except SQLAlchemyError as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Knowledge-base retrieval test failed.",
        ) from exc

    documents = []
    context_sections = []
    seen_documents = set()

    for chunk in chunks:
        source_document = chunk.source_document
        if not source_document or source_document in seen_documents:
            continue

        seen_documents.add(source_document)
        documents.append(source_document)
        context_sections.append(chunk.content)

        if len(documents) == 3:
            break

    return {
        "documents": documents,
        "context": "\n\n".join(context_sections),
    }

@router.post("/document")
def create_document(
    payload: KnowledgeDocumentCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_admin),
):
    if not payload.content.strip():
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Document content cannot be empty.",
        )

    category_dir = _category_directory(payload.category)
    category_dir.mkdir(parents=True, exist_ok=True)
    file_path = _category_document_path(
        payload.category, payload.filename, must_exist=False
    )

    if file_path.exists() or _filename_in_use(payload.filename):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A document with that filename already exists.",
        )

    try:
        file_path.write_text(payload.content, encoding="utf-8")
    except OSError as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Knowledge-base document could not be saved.",
        ) from exc

    _sync_file_change(db, file_path, previous_content=None)
    return {"message": "Document created.", "filename": payload.filename}


@router.delete("/document/{category}/{filename}")
def delete_document(
    category: str,
    filename: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_admin),
):
    file_path = _category_document_path(category, filename)

    if _filename_in_use(filename, except_path=file_path):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Another knowledge-base category uses that filename; resolve the duplicate before deleting it.",
        )

    try:
        previous_content = file_path.read_bytes()
        file_path.unlink()
    except OSError as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Knowledge-base document could not be deleted.",
        ) from exc

    _sync_file_change(db, file_path, previous_content)
    return {"message": "Document deleted."}


@router.post("/upload")
async def upload_document(
    category: str = Form(...),
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_admin),
):
    if not file.filename:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="A filename is required.",
        )

    category_dir = _category_directory(category)
    category_dir.mkdir(parents=True, exist_ok=True)
    destination = _category_document_path(
        category, file.filename, must_exist=False
    )

    if destination.exists() or _filename_in_use(file.filename):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A document with that filename already exists.",
        )

    contents = await file.read(MAX_UPLOAD_BYTES + 1)
    if len(contents) > MAX_UPLOAD_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail="Knowledge-base uploads must be 2 MB or smaller.",
        )

    if not contents.strip():
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="The uploaded document is empty.",
        )

    try:
        content_text = contents.decode("utf-8")
    except UnicodeDecodeError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Uploaded knowledge-base documents must use UTF-8 encoding.",
        ) from exc

    if not content_text.strip():
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="The uploaded document is empty.",
        )

    try:
        destination.write_bytes(contents)
    except OSError as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Uploaded document could not be saved.",
        ) from exc

    _sync_file_change(db, destination, previous_content=None)
    return {"message": "Document uploaded.", "filename": file.filename}


@router.get("/documents")
def list_documents():
    documents = {}

    root_files = sorted(
        file.name
        for file in KNOWLEDGE_BASE_DIR.glob("*.md")
        if file.is_file() and file.name not in EXCLUDED_FILES
    )
    if root_files:
        documents["overview"] = root_files

    for category_dir in sorted(KNOWLEDGE_BASE_DIR.iterdir()):
        if not category_dir.is_dir():
            continue

        category = category_dir.name
        if category == "overview":
            continue

        documents[category] = sorted(
            file.name
            for file in category_dir.iterdir()
            if file.is_file()
            and file.suffix == ".md"
            and file.name not in EXCLUDED_FILES
        )

    return {"documents": documents}


@router.get("/document/{category}/{filename}")
def get_document(category: str, filename: str):
    file_path = _category_document_path(category, filename)
    try:
        content = file_path.read_text(encoding="utf-8")
    except OSError as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Knowledge-base document could not be read.",
        ) from exc

    return {"filename": filename, "content": content}
