import re

from fastapi import APIRouter, Depends, HTTPException, status, UploadFile, File, Form
from pydantic import BaseModel, Field
from sqlalchemy.exc import SQLAlchemyError, IntegrityError
from sqlalchemy.orm import Session

from app.admin.router import require_admin
from app.database import get_db
from app.db_tables import KnowledgeChunk, KnowledgeDocument, User
from app.load_kb import EXCLUDED_FILES, chunk_text, sync_knowledge_base
from app.retr_aug_gen import create_embedding


router = APIRouter(
    prefix="/knowledge-base",
    tags=["Knowledge Base"],
    dependencies=[Depends(require_admin)],
)

MAX_UPLOAD_BYTES = 2 * 1024 * 1024


class KnowledgeDocumentCreate(BaseModel):
    category: str
    filename: str
    content: str


class KnowledgeDocumentUpdate(BaseModel):
    content: str = Field(min_length=1, max_length=100_000)


class RetrievalTestRequest(BaseModel):
    query: str = Field(min_length=1, max_length=2_000)


def _validate_category(category: str) -> str:
    if not isinstance(category, str) or not re.fullmatch(r"[a-z0-9_-]{1,50}", category):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid knowledge-base category.",
        )
    return category


def _validate_filename(filename: str) -> str:
    if (
        not isinstance(filename, str)
        or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]{0,119}\.(?:md|txt)", filename, re.IGNORECASE)
        or filename in EXCLUDED_FILES
    ):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Knowledge-base document not found.",
        )
    return filename


def _find_document(db: Session, category: str, filename: str):
    _validate_category(category)
    _validate_filename(filename)

    document = db.query(KnowledgeDocument).filter(
        KnowledgeDocument.category == category,
        KnowledgeDocument.filename == filename,
    ).first()

    if document is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Knowledge-base document not found.",
        )

    return document


def _save_new_document(db: Session, category: str, filename: str, content: str):
    _validate_category(category)
    _validate_filename(filename)

    if not content.strip():
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Document content cannot be empty.",
        )

    existing = db.query(KnowledgeDocument.id).filter(
        KnowledgeDocument.filename == filename
    ).first()

    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A document with that filename already exists.",
        )

    try:
        db.add(KnowledgeDocument(
            category=category,
            filename=filename,
            content=content,
        ))
        db.flush()
        sync_knowledge_base(db)
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A document with that filename already exists.",
        ) from exc
    except Exception as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Knowledge-base document could not be saved and indexed.",
        ) from exc


@router.put("/document/{category}/{filename}")
def update_knowledge_document(
    category: str,
    filename: str,
    payload: KnowledgeDocumentUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_admin),
):
    document = _find_document(db, category, filename)

    if not payload.content.strip():
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Knowledge-base document content cannot be empty.",
        )

    try:
        document.content = payload.content
        sync_knowledge_base(db)
    except Exception as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Knowledge-base document could not be saved and indexed.",
        ) from exc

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
            .order_by(KnowledgeChunk.embedding.cosine_distance(query_embedding))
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
    _save_new_document(db, payload.category, payload.filename, payload.content)
    return {"message": "Document created.", "filename": payload.filename}


@router.delete("/document/{category}/{filename}")
def delete_document(
    category: str,
    filename: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_admin),
):
    document = _find_document(db, category, filename)

    try:
        db.query(KnowledgeChunk).filter(
            KnowledgeChunk.source_document == filename
        ).delete(synchronize_session=False)

        db.delete(document)
        db.commit()
    except Exception as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Knowledge-base document could not be deleted.",
        ) from exc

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

    _save_new_document(db, category, file.filename, content_text)
    return {"message": "Document uploaded.", "filename": file.filename}


@router.get("/documents")
def list_documents(db: Session = Depends(get_db)):
    try:
        rows = db.query(KnowledgeDocument).order_by(
            KnowledgeDocument.category,
            KnowledgeDocument.filename,
        ).all()
    except SQLAlchemyError as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Knowledge-base documents could not be loaded.",
        ) from exc

    documents = {}
    for row in rows:
        if row.filename in EXCLUDED_FILES:
            continue
        documents.setdefault(row.category, []).append(row.filename)

    return {"documents": documents}


@router.get("/document/{category}/{filename}")
def get_document(
    category: str,
    filename: str,
    db: Session = Depends(get_db),
):
    document = _find_document(db, category, filename)
    return {"filename": filename, "content": document.content}
