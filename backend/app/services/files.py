import base64
import csv
import io
import os
import re
import uuid
from pathlib import Path

from docx import Document as DocxDocument
from fastapi import HTTPException, UploadFile, status
from pypdf import PdfReader

from app.core.config import settings
from app.providers.base import estimate_token_count

ALLOWED_EXTENSIONS = {
    ".txt",
    ".md",
    ".csv",
    ".json",
    ".py",
    ".js",
    ".ts",
    ".tsx",
    ".jsx",
    ".sql",
    ".pdf",
    ".docx",
    ".png",
    ".jpg",
    ".jpeg",
    ".webp",
}

IMAGE_EXTENSIONS = {".png", ".jpg", ".jpeg", ".webp"}


def sanitize_filename(name: str) -> str:
    base = os.path.basename(name or "upload")
    cleaned = re.sub(r"[^A-Za-z0-9._-]", "_", base)
    return cleaned[:200] or "upload"


def chunk_text(text: str, max_chars: int = 1800, overlap: int = 200) -> list[str]:
    if not text.strip():
        return []
    chunks: list[str] = []
    start = 0
    length = len(text)
    while start < length:
        end = min(length, start + max_chars)
        chunk = text[start:end].strip()
        if chunk:
            chunks.append(chunk)
        if end >= length:
            break
        start = max(start + 1, end - overlap)
    return chunks


def extract_document_text(content: bytes, ext: str) -> str:
    if ext in {".txt", ".md", ".json", ".py", ".js", ".ts", ".tsx", ".jsx", ".sql"}:
        return content.decode("utf-8", errors="replace")

    if ext == ".csv":
        decoded = content.decode("utf-8", errors="replace")
        reader = csv.reader(io.StringIO(decoded))
        rows = [" | ".join(row) for _, row in zip(range(1000), reader)]
        return "\n".join(rows)

    if ext == ".pdf":
        reader = PdfReader(io.BytesIO(content))
        pages: list[str] = []
        for idx, page in enumerate(reader.pages):
            txt = page.extract_text() or ""
            if txt.strip():
                pages.append(f"[Page {idx + 1}]\n{txt.strip()}")
        return "\n\n".join(pages)

    if ext == ".docx":
        doc = DocxDocument(io.BytesIO(content))
        paras = [p.text.strip() for p in doc.paragraphs if p.text.strip()]
        return "\n\n".join(paras)

    return ""


async def process_and_store_upload(
    file: UploadFile,
    user_id: str,
) -> dict:
    original_name = sanitize_filename(file.filename or "file")
    ext = Path(original_name).suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unsupported file type '{ext}'. Allowed: {', '.join(sorted(ALLOWED_EXTENSIONS))}",
        )

    raw_bytes = await file.read()
    max_bytes = settings.MAX_UPLOAD_SIZE_MB * 1024 * 1024
    if len(raw_bytes) == 0:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Uploaded file is empty.")
    if len(raw_bytes) > max_bytes:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"File exceeds maximum size of {settings.MAX_UPLOAD_SIZE_MB} MB.",
        )

    user_dir = Path(settings.UPLOAD_DIR) / user_id
    user_dir.mkdir(parents=True, exist_ok=True)
    stored_name = f"{uuid.uuid4()}_{original_name}"
    storage_path = user_dir / stored_name
    storage_path.write_bytes(raw_bytes)

    is_image = ext in IMAGE_EXTENSIONS
    extracted_text: str | None = None
    chunks: list[str] = []
    processing_status = "processed"

    if is_image:
        processing_status = "image_ready"
    else:
        try:
            extracted_text = extract_document_text(raw_bytes, ext)
            chunks = chunk_text(extracted_text)
        except Exception as exc:
            processing_status = f"extraction_failed: {exc}"
            extracted_text = ""

    return {
        "filename": original_name,
        "content_type": file.content_type or "application/octet-stream",
        "size_bytes": len(raw_bytes),
        "storage_path": str(storage_path),
        "extracted_text": extracted_text,
        "chunks": [
            {"chunk_index": idx, "content": ch, "token_estimate": estimate_token_count(ch)}
            for idx, ch in enumerate(chunks)
        ],
        "processing_status": processing_status,
        "is_image": is_image,
    }


def load_image_as_data_url(storage_path: str, content_type: str) -> str | None:
    p = Path(storage_path)
    if not p.exists():
        return None
    b64 = base64.b64encode(p.read_bytes()).decode("ascii")
    mime = content_type if content_type.startswith("image/") else "image/png"
    return f"data:{mime};base64,{b64}"


def retrieve_relevant_chunks(chunks: list[str], query: str, top_k: int = 4) -> list[str]:
    if len(chunks) <= top_k:
        return chunks
    terms = {w.lower() for w in re.findall(r"[A-Za-z0-9_]{3,}", query)}
    if not terms:
        return chunks[:top_k]

    scored = []
    for idx, ch in enumerate(chunks):
        lower = ch.lower()
        hits = sum(lower.count(t) for t in terms)
        scored.append((hits, -idx, ch))
    scored.sort(reverse=True)
    selected = [item[2] for item in scored[:top_k]]
    return selected

