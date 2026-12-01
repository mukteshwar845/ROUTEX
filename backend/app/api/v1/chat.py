import asyncio
import json
import uuid
from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.responses import StreamingResponse
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, get_user_workspace, rate_limit_dependency
from app.core.config import settings
from app.db.session import AsyncSessionLocal, get_db
from app.models.entities import (
    Attachment,
    Conversation,
    DocumentChunk,
    Message,
    RoutingDecision,
    User,
    UserPreference,
)
from app.providers.base import ChatMessageInput, estimate_token_count
from app.routing.engine import router_engine
from app.schemas.api import ChatStreamRequest
from app.services.files import IMAGE_EXTENSIONS, load_image_as_data_url, retrieve_relevant_chunks

router = APIRouter(prefix="/chat", tags=["chat"])

# In-process registry of active cancellation events keyed by stream_id -> (user_id, asyncio.Event)
_ACTIVE_STREAMS: dict[str, tuple[str, asyncio.Event]] = {}


def _format_sse(event: str, data: dict[str, Any]) -> str:
    return f"event: {event}\ndata: {json.dumps(data, default=str)}\n\n"


@router.post("/stop/{stream_id}")
async def stop_stream(stream_id: str, current_user: User = Depends(get_current_user)):
    entry = _ACTIVE_STREAMS.get(stream_id)
    if not entry:
        return {"status": "not_active"}
    owner_id, cancel_event = entry
    if owner_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not stream owner.")
    cancel_event.set()
    return {"status": "stopping", "stream_id": stream_id}


@router.post(
    "/stream",
    dependencies=[Depends(rate_limit_dependency(settings.RATE_LIMIT_PER_MINUTE, "chat"))],
)
async def stream_chat(
    payload: ChatStreamRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    ws = await get_user_workspace(payload.workspace_id, current_user, db)

    # Create or load conversation
    if payload.conversation_id:
        res = await db.execute(
            select(Conversation).where(
                Conversation.id == payload.conversation_id,
                Conversation.user_id == current_user.id,
            )
        )
        conv = res.scalar_one_or_none()
        if not conv:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Conversation not found.")
        conv.model_preference = payload.model_preference
    else:
        title_text = payload.message.strip().splitlines()[0][:64] or "New Chat"
        conv = Conversation(
            workspace_id=ws.id,
            user_id=current_user.id,
            title=title_text,
            model_preference=payload.model_preference,
        )
        db.add(conv)
        await db.flush()

    # Handle edit or regenerate message cleanup
    if payload.edit_message_id:
        msg_res = await db.execute(
            select(Message).where(Message.id == payload.edit_message_id, Message.conversation_id == conv.id)
        )
        target_msg = msg_res.scalar_one_or_none()
        if not target_msg:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Message to edit not found.")
        await db.execute(
            delete(Message).where(
                Message.conversation_id == conv.id,
                Message.created_at >= target_msg.created_at,
            )
        )
        await db.flush()
    elif payload.regenerate_message_id:
        msg_res = await db.execute(
            select(Message).where(
                Message.id == payload.regenerate_message_id, Message.conversation_id == conv.id
            )
        )
        target_msg = msg_res.scalar_one_or_none()
        if target_msg and target_msg.role == "assistant":
            await db.delete(target_msg)
            await db.flush()

    # Load attachments owned by user
    attachments_meta: list[dict[str, Any]] = []
    doc_context_parts: list[str] = []
    image_data_urls: list[str] = []
    attachment_tokens = 0
    has_documents = False

    attachment_ids_to_load = list(payload.attachment_ids)
    if payload.regenerate_message_id and not attachment_ids_to_load:
        prev_user_res = await db.execute(
            select(Message)
            .where(Message.conversation_id == conv.id, Message.role == "user")
            .order_by(Message.created_at.desc())
        )
        last_user = prev_user_res.scalars().first()
        if last_user and last_user.attachments_json:
            attachment_ids_to_load = [a["id"] for a in last_user.attachments_json if a.get("id")]

    if attachment_ids_to_load:
        att_res = await db.execute(
            select(Attachment).where(
                Attachment.id.in_(attachment_ids_to_load),
                Attachment.user_id == current_user.id,
            )
        )
        atts = att_res.scalars().all()
        for att in atts:
            if not att.conversation_id:
                att.conversation_id = conv.id
            ext = "." + att.filename.rsplit(".", 1)[-1].lower() if "." in att.filename else ""
            is_img = ext in IMAGE_EXTENSIONS or att.content_type.startswith("image/")
            attachments_meta.append(
                {
                    "id": att.id,
                    "filename": att.filename,
                    "content_type": att.content_type,
                    "size_bytes": att.size_bytes,
                    "is_image": is_img,
                }
            )
            if is_img:
                data_url = load_image_as_data_url(att.storage_path, att.content_type)
                if data_url:
                    image_data_urls.append(data_url)
            else:
                has_documents = True
                chunk_res = await db.execute(
                    select(DocumentChunk)
                    .where(DocumentChunk.attachment_id == att.id)
                    .order_by(DocumentChunk.chunk_index.asc())
                )
                chunks = [c.content for c in chunk_res.scalars().all()]
                if chunks:
                    relevant = retrieve_relevant_chunks(chunks, payload.message, top_k=5)
                    excerpt = "\n\n".join(relevant)
                    doc_context_parts.append(f"--- Document: {att.filename} ---\n{excerpt}")
                    attachment_tokens += estimate_token_count(excerpt)
                elif att.extracted_text:
                    snippet = att.extracted_text[:6000]
                    doc_context_parts.append(f"--- Document: {att.filename} ---\n{snippet}")
                    attachment_tokens += estimate_token_count(snippet)

    # Persist user message unless regenerating an existing assistant turn
    if not payload.regenerate_message_id:
        user_msg = Message(
            conversation_id=conv.id,
            role="user",
            content=payload.message,
            attachments_json=attachments_meta,
        )
        db.add(user_msg)
        await db.flush()

    conv.updated_at = datetime.now(timezone.utc)
    await db.commit()

    # Build message history for LLM
    hist_res = await db.execute(
        select(Message)
        .where(Message.conversation_id == conv.id)
        .order_by(Message.created_at.asc())
    )
    history_rows = hist_res.scalars().all()

    pref_res = await db.execute(select(UserPreference).where(UserPreference.user_id == current_user.id))
    user_pref = pref_res.scalar_one_or_none()

    llm_messages: list[ChatMessageInput] = []
    system_base = "You are ROUTEX, a helpful, accurate, and concise AI assistant."
    if user_pref and user_pref.custom_instructions:
        system_base += f"\n\nUser custom instructions:\n{user_pref.custom_instructions}"
    llm_messages.append(ChatMessageInput(role="system", content=system_base))

    # Keep recent window of messages
    for idx, msg in enumerate(history_rows[-20:]):
        is_last = idx == len(history_rows[-20:]) - 1
        content = msg.content
        imgs: list[str] = []
        if is_last and msg.role == "user":
            if doc_context_parts:
                content = (
                    f"{msg.content}\n\n[Attached Document Excerpts]\n"
                    + "\n\n".join(doc_context_parts)
                )
            if image_data_urls:
                imgs = image_data_urls
        llm_messages.append(ChatMessageInput(role=msg.role, content=content, images=imgs))

    stream_id = str(uuid.uuid4())
    cancel_event = asyncio.Event()
    _ACTIVE_STREAMS[stream_id] = (current_user.id, cancel_event)

    conv_id = conv.id
    ws_id = ws.id
    uid = current_user.id
    conv_title = conv.title

    async def event_generator():
        accumulated = ""
        final_meta: dict[str, Any] | None = None
        is_partial = False
        error_message: str | None = None
        decision_id: str | None = None

        try:
            yield _format_sse(
                "session",
                {
                    "stream_id": stream_id,
                    "conversation_id": conv_id,
                    "title": conv_title,
                },
            )

            async with AsyncSessionLocal() as stream_db:
                async for ev in router_engine.execute_stream(
                    db=stream_db,
                    workspace_id=ws_id,
                    user_id=uid,
                    conversation_id=conv_id,
                    prompt=payload.message,
                    messages=llm_messages,
                    preference=payload.model_preference,
                    explicit_model_id=payload.explicit_model_id,
                    attachment_tokens=attachment_tokens,
                    has_images=bool(image_data_urls),
                    has_documents=has_documents,
                    cancel_event=cancel_event,
                ):
                    if await request.is_disconnected():
                        cancel_event.set()
                        is_partial = True
                        break

                    if ev.event == "routing":
                        decision_id = ev.data.get("routing_decision_id")
                    elif ev.event == "delta":
                        accumulated += ev.data.get("delta", "")
                    elif ev.event == "replace_content":
                        accumulated = ev.data.get("content", "")
                    elif ev.event == "metadata":
                        final_meta = ev.data
                    elif ev.event == "error":
                        error_message = ev.data.get("error")
                    elif ev.event == "done":
                        is_partial = bool(ev.data.get("is_partial"))
                        if ev.data.get("content"):
                            accumulated = ev.data["content"]
                        if ev.data.get("metadata"):
                            final_meta = ev.data["metadata"]
                        if ev.data.get("error_message"):
                            error_message = ev.data["error_message"]

                    yield _format_sse(ev.event, ev.data)

                # Save assistant message if any content or partial output was generated
                if accumulated or is_partial:
                    assistant_msg = Message(
                        conversation_id=conv_id,
                        role="assistant",
                        content=accumulated if accumulated else "[Generation stopped before output]",
                        execution_metadata_json=final_meta,
                        is_partial=is_partial,
                        error_message=error_message,
                    )
                    stream_db.add(assistant_msg)
                    await stream_db.flush()
                    if decision_id:
                        dec_res = await stream_db.execute(
                            select(RoutingDecision).where(RoutingDecision.id == decision_id)
                        )
                        dec = dec_res.scalar_one_or_none()
                        if dec:
                            dec.message_id = assistant_msg.id

                    conv_res = await stream_db.execute(
                        select(Conversation).where(Conversation.id == conv_id)
                    )
                    c_row = conv_res.scalar_one_or_none()
                    if c_row:
                        c_row.updated_at = datetime.now(timezone.utc)
                    await stream_db.commit()

                    yield _format_sse(
                        "saved",
                        {
                            "message_id": assistant_msg.id,
                            "conversation_id": conv_id,
                            "is_partial": is_partial,
                        },
                    )
        except Exception as exc:
            yield _format_sse(
                "error",
                {"error": f"Streaming failed: {exc}", "code": "stream_internal_error"},
            )
        finally:
            _ACTIVE_STREAMS.pop(stream_id, None)

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )

