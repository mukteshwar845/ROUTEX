from pathlib import Path

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, get_user_workspace
from app.db.session import get_db
from app.models.entities import Attachment, DocumentChunk, User
from app.services.files import process_and_store_upload

router = APIRouter(prefix="/files", tags=["files"])


@router.post("/upload", status_code=status.HTTP_201_CREATED)
async def upload_file(
    file: UploadFile = File(...),
    workspace_id: str | None = Form(default=None),
    conversation_id: str | None = Form(default=None),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    ws = await get_user_workspace(workspace_id, current_user, db)
    processed = await process_and_store_upload(file, current_user.id)

    attachment = Attachment(
        user_id=current_user.id,
        workspace_id=ws.id,
        conversation_id=conversation_id,
        filename=processed["filename"],
        content_type=processed["content_type"],
        size_bytes=processed["size_bytes"],
        storage_path=processed["storage_path"],
        extracted_text=processed["extracted_text"],
        chunk_count=len(processed["chunks"]),
        processing_status=processed["processing_status"],
    )
    db.add(attachment)
    await db.flush()

    for ch in processed["chunks"]:
        db.add(
            DocumentChunk(
                attachment_id=attachment.id,
                chunk_index=ch["chunk_index"],
                content=ch["content"],
                token_estimate=ch["token_estimate"],
            )
        )

    await db.commit()
    await db.refresh(attachment)
    return {
        "id": attachment.id,
        "filename": attachment.filename,
        "content_type": attachment.content_type,
        "size_bytes": attachment.size_bytes,
        "chunk_count": attachment.chunk_count,
        "processing_status": attachment.processing_status,
        "is_image": processed["is_image"],
        "text_preview": (attachment.extracted_text or "")[:300],
        "created_at": attachment.created_at,
    }


@router.get("")
async def list_files(
    workspace_id: str | None = None,
    limit: int = Query(default=50, ge=1, le=200),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    ws = await get_user_workspace(workspace_id, current_user, db)
    res = await db.execute(
        select(Attachment)
        .where(Attachment.user_id == current_user.id, Attachment.workspace_id == ws.id)
        .order_by(Attachment.created_at.desc())
        .limit(limit)
    )
    rows = res.scalars().all()
    return [
        {
            "id": a.id,
            "filename": a.filename,
            "content_type": a.content_type,
            "size_bytes": a.size_bytes,
            "chunk_count": a.chunk_count,
            "processing_status": a.processing_status,
            "conversation_id": a.conversation_id,
            "text_preview": (a.extracted_text or "")[:250],
            "created_at": a.created_at,
        }
        for a in rows
    ]


@router.delete("/{file_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_file(
    file_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(
        select(Attachment).where(Attachment.id == file_id, Attachment.user_id == current_user.id)
    )
    att = res.scalar_one_or_none()
    if not att:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="File not found.")
    try:
        Path(att.storage_path).unlink(missing_ok=True)
    except Exception:
        pass
    await db.delete(att)
    await db.commit()
    return None

