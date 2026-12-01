import secrets

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.api.deps import get_current_user, get_user_workspace
from app.db.session import get_db
from app.models.entities import Conversation, Feedback, Message, User
from app.schemas.api import (
    ConversationCreate,
    ConversationDetailOut,
    ConversationOut,
    ConversationUpdate,
    MessageFeedbackRequest,
)

router = APIRouter(tags=["conversations"])


async def _get_owned_conversation(
    conversation_id: str,
    user: User,
    db: AsyncSession,
    with_messages: bool = False,
) -> Conversation:
    stmt = select(Conversation).where(
        Conversation.id == conversation_id,
        Conversation.user_id == user.id,
    )
    if with_messages:
        stmt = stmt.options(selectinload(Conversation.messages))
    res = await db.execute(stmt)
    conv = res.scalar_one_or_none()
    if not conv:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Conversation not found.")
    return conv


@router.get("/conversations", response_model=list[ConversationOut])
async def list_conversations(
    workspace_id: str | None = None,
    q: str | None = None,
    archived: bool = False,
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    ws = await get_user_workspace(workspace_id, current_user, db)
    stmt = select(Conversation).where(
        Conversation.user_id == current_user.id,
        Conversation.workspace_id == ws.id,
        Conversation.is_archived.is_(archived),
    )
    if q and q.strip():
        pattern = f"%{q.strip()}%"
        stmt = stmt.where(Conversation.title.ilike(pattern))

    stmt = stmt.order_by(Conversation.updated_at.desc()).offset(offset).limit(limit)
    res = await db.execute(stmt)
    return res.scalars().all()


@router.post("/conversations", response_model=ConversationOut, status_code=status.HTTP_201_CREATED)
async def create_conversation(
    payload: ConversationCreate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    ws = await get_user_workspace(payload.workspace_id, current_user, db)
    conv = Conversation(
        workspace_id=ws.id,
        user_id=current_user.id,
        title=payload.title.strip() or "New Chat",
        model_preference=payload.model_preference,
    )
    db.add(conv)
    await db.commit()
    await db.refresh(conv)
    return conv


@router.get("/conversations/{conversation_id}", response_model=ConversationDetailOut)
async def get_conversation(
    conversation_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    return await _get_owned_conversation(conversation_id, current_user, db, with_messages=True)


@router.patch("/conversations/{conversation_id}", response_model=ConversationOut)
async def update_conversation(
    conversation_id: str,
    payload: ConversationUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    conv = await _get_owned_conversation(conversation_id, current_user, db)
    for field, val in payload.model_dump(exclude_unset=True).items():
        setattr(conv, field, val)
    await db.commit()
    await db.refresh(conv)
    return conv


@router.delete("/conversations/{conversation_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_conversation(
    conversation_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    conv = await _get_owned_conversation(conversation_id, current_user, db)
    await db.delete(conv)
    await db.commit()
    return None


@router.post("/conversations/{conversation_id}/share")
async def share_conversation(
    conversation_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    conv = await _get_owned_conversation(conversation_id, current_user, db)
    if not conv.share_token:
        conv.share_token = secrets.token_urlsafe(24)
        await db.commit()
        await db.refresh(conv)
    return {"share_token": conv.share_token, "share_path": f"/shared/{conv.share_token}"}


@router.get("/conversations/shared/{share_token}", response_model=ConversationDetailOut)
async def get_shared_conversation(share_token: str, db: AsyncSession = Depends(get_db)):
    res = await db.execute(
        select(Conversation)
        .options(selectinload(Conversation.messages))
        .where(Conversation.share_token == share_token)
    )
    conv = res.scalar_one_or_none()
    if not conv:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Shared conversation not found.")
    return conv


@router.post("/messages/{message_id}/feedback")
async def submit_message_feedback(
    message_id: str,
    payload: MessageFeedbackRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(
        select(Message)
        .join(Conversation, Message.conversation_id == Conversation.id)
        .where(Message.id == message_id, Conversation.user_id == current_user.id)
    )
    msg = res.scalar_one_or_none()
    if not msg:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Message not found.")

    fb_res = await db.execute(
        select(Feedback).where(Feedback.user_id == current_user.id, Feedback.message_id == message_id)
    )
    fb = fb_res.scalar_one_or_none()
    if fb:
        fb.rating = payload.rating
        fb.comment = payload.comment
    else:
        fb = Feedback(
            user_id=current_user.id,
            message_id=message_id,
            rating=payload.rating,
            comment=payload.comment,
        )
        db.add(fb)
    await db.commit()
    return {"status": "recorded", "rating": payload.rating}

