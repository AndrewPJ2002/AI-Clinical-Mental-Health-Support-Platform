from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database import SessionLocal
from app.db_tables import KnowledgeChunk, KnowledgeDocument
from app.retr_aug_gen import create_embedding


PROJECT_ROOT = Path(__file__).resolve().parents[2]
KB_DIR = PROJECT_ROOT / "knowledge-base"
EXCLUDED_FILES = {"about_knowledge_base.md"}


def chunk_text(text: str, size: int = 500, overlap: int = 75) -> list[str]:
    paragraphs = [
        paragraph.strip()
        for paragraph in text.split("\n\n")
        if paragraph.strip()
    ]
    chunks = []
    current = ""

    for paragraph in paragraphs:
        if len(paragraph) > size:
            if current:
                chunks.append(current)
                current = ""
            start = 0
            while start < len(paragraph):
                end = min(start + size, len(paragraph))
                chunks.append(paragraph[start:end].strip())
                if end == len(paragraph):
                    break
                start = end - overlap
            continue

        candidate = f"{current}\n\n{paragraph}" if current else paragraph
        if len(candidate) <= size:
            current = candidate
        else:
            if current:
                chunks.append(current)
            current = paragraph

    if current:
        chunks.append(current)

    return chunks


def seed_knowledge_documents(db: Session) -> int:
    """Import bundled documents once, without overwriting database content."""
    if not KB_DIR.is_dir():
        return 0

    inserted = 0
    for file in sorted(KB_DIR.rglob("*.md")):
        existing = db.query(KnowledgeDocument.id).filter(
            KnowledgeDocument.filename == file.name
        ).first()
        if existing:
            continue

        relative = file.relative_to(KB_DIR)
        category = relative.parts[0] if len(relative.parts) > 1 else "overview"

        db.add(KnowledgeDocument(
            category=category,
            filename=file.name,
            content=file.read_text(encoding="utf-8"),
        ))
        inserted += 1

    db.flush()
    return inserted


def sync_knowledge_base(db: Session) -> dict[str, int]:
    """Synchronize chunks from persistent PostgreSQL documents."""
    try:
        documents = db.query(KnowledgeDocument).order_by(
            KnowledgeDocument.filename
        ).all()

        replacements = {}
        for document in documents:
            if document.filename in EXCLUDED_FILES:
                continue

            chunks = list(dict.fromkeys(chunk_text(document.content)))
            stored = {
                row[0] for row in db.query(KnowledgeChunk.content).filter(
                    KnowledgeChunk.source_document == document.filename
                ).all()
            }

            if stored == set(chunks):
                continue

            replacements[document.filename] = [
                KnowledgeChunk(
                    source_document=document.filename,
                    content=chunk,
                    embedding=create_embedding(chunk),
                )
                for chunk in chunks
            ]

        for filename, records in replacements.items():
            db.query(KnowledgeChunk).filter(
                KnowledgeChunk.source_document == filename
            ).delete(synchronize_session=False)
            db.add_all(records)

        db.commit()

        return {
            "seeded_documents": 0,
            "updated_documents": len(replacements),
            "removed_documents": 0,
        }

    except Exception:
        db.rollback()
        raise


def initialize_knowledge_base(db: Session) -> dict[str, int]:
    """Seed bundled documents only during explicit initialization."""
    try:
        if not db.query(KnowledgeDocument.id).first():
            seed_knowledge_documents(db)
        return sync_knowledge_base(db)
    except Exception:
        db.rollback()
        raise


def load_knowledge_base() -> None:
    db = SessionLocal()
    try:
        result = initialize_knowledge_base(db)
        print(f"Knowledge base synchronized: {result}")
    finally:
        db.close()


def rebuild_knowledge_base() -> None:
    """Compatibility wrapper; safely syncs without destructive full rebuilds."""
    load_knowledge_base()


if __name__ == "__main__":
    load_knowledge_base()
