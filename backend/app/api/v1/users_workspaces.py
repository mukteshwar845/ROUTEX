import re
import uuid

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, get_user_workspace
from app.core.config import settings
from app.core.security import hash_password, verify_password
from app.db.session import get_db
from app.models.entities import RoutingRule, User, UserPreference, Workspace, WorkspaceMember
from app.schemas.api import (
    ChangePasswordRequest,
    PreferencesOut,
    PreferencesUpdate,
    UserOut,
    WorkspaceCreate,
    WorkspaceOut,
    WorkspaceUpdate,
)

router = APIRouter(tags=["users_workspaces_settings"])


@router.get("/workspaces", response_model=list[WorkspaceOut])
async def list_workspaces(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(
        select(Workspace)
        .outerjoin(WorkspaceMember, WorkspaceMember.workspace_id == Workspace.id)
        .where((Workspace.owner_id == current_user.id) | (WorkspaceMember.user_id == current_user.id))
        .distinct()
        .order_by(Workspace.created_at.asc())
    )
    return res.scalars().all()


@router.post("/workspaces", response_model=WorkspaceOut, status_code=status.HTTP_201_CREATED)
async def create_workspace(
    payload: WorkspaceCreate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    base_slug = re.sub(r"[^a-z0-9]+", "-", payload.name.lower()).strip("-") or "workspace"
    ws = Workspace(
        name=payload.name.strip(),
        slug=f"{base_slug}-{uuid.uuid4().hex[:6]}",
        owner_id=current_user.id,
        settings_json={},
    )
    db.add(ws)
    await db.flush()
    db.add(WorkspaceMember(workspace_id=ws.id, user_id=current_user.id, role="owner"))
    db.add(
        RoutingRule(
            workspace_id=ws.id,
            name="Default Cost-Optimal Policy",
            is_enabled=True,
            priority=100,
            local_max_complexity=settings.DEFAULT_LOCAL_MAX_COMPLEXITY,
            balanced_max_complexity=settings.DEFAULT_BALANCED_MAX_COMPLEXITY,
            max_escalations=settings.DEFAULT_MAX_ESCALATIONS,
            min_quality_score=0.65,
            enable_task_splitting=True,
        )
    )
    await db.commit()
    await db.refresh(ws)
    return ws


@router.patch("/workspaces/{workspace_id}", response_model=WorkspaceOut)
async def update_workspace(
    workspace_id: str,
    payload: WorkspaceUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    ws = await get_user_workspace(workspace_id, current_user, db)
    if ws.owner_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only the workspace owner can rename this workspace.",
        )
    ws.name = payload.name.strip()
    await db.commit()
    await db.refresh(ws)
    return ws


@router.get("/settings", response_model=PreferencesOut)
async def get_settings_preferences(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(select(UserPreference).where(UserPreference.user_id == current_user.id))
    pref = res.scalar_one_or_none()
    if not pref:
        pref = UserPreference(user_id=current_user.id)
        db.add(pref)
        await db.commit()
        await db.refresh(pref)
    return pref


@router.patch("/settings", response_model=PreferencesOut)
async def update_settings_preferences(
    payload: PreferencesUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(select(UserPreference).where(UserPreference.user_id == current_user.id))
    pref = res.scalar_one_or_none()
    if not pref:
        pref = UserPreference(user_id=current_user.id)
        db.add(pref)

    for field, val in payload.model_dump(exclude_unset=True).items():
        setattr(pref, field, val)

    await db.commit()
    await db.refresh(pref)
    return pref


@router.patch("/users/me", response_model=UserOut)
async def update_profile(
    full_name: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    cleaned = full_name.strip()
    if not cleaned:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Name cannot be empty.")
    current_user.full_name = cleaned[:120]
    await db.commit()
    await db.refresh(current_user)
    return current_user


@router.post("/users/me/password")
async def change_password(
    payload: ChangePasswordRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    if not verify_password(payload.current_password, current_user.hashed_password):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Current password is incorrect.",
        )
    if payload.current_password == payload.new_password:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="New password must be different from your current password.",
        )
    current_user.hashed_password = hash_password(payload.new_password)
    await db.commit()
    return {"message": "Password updated successfully."}

