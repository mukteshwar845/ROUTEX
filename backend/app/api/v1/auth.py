import re
import uuid
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, rate_limit_dependency
from app.core.config import settings
from app.core.redis import cache_client
from app.core.security import (
    create_access_token,
    decode_token,
    generate_reset_token,
    hash_password,
    hash_token,
    verify_password,
)
from app.db.session import get_db
from app.models.entities import (
    AuditLog,
    PasswordResetToken,
    RoutingRule,
    User,
    UserPreference,
    Workspace,
    WorkspaceMember,
)
from app.schemas.api import (
    PasswordResetConfirm,
    PasswordResetRequest,
    UserLogin,
    UserOut,
    UserRegister,
)

router = APIRouter(prefix="/auth", tags=["auth"])


def _slugify(name: str) -> str:
    base = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-") or "workspace"
    return f"{base}-{uuid.uuid4().hex[:6]}"


@router.post(
    "/register",
    response_model=dict,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(rate_limit_dependency(settings.AUTH_RATE_LIMIT_PER_MINUTE, "auth_reg"))],
)
async def register(payload: UserRegister, request: Request, response: Response, db: AsyncSession = Depends(get_db)):
    email = payload.email.lower().strip()
    existing = await db.execute(select(User).where(User.email == email))
    if existing.scalar_one_or_none():
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="An account with this email already exists.")

    user = User(
        email=email,
        hashed_password=hash_password(payload.password),
        full_name=payload.full_name.strip(),
        is_active=True,
        is_verified=False,
        is_admin=False,
    )
    db.add(user)
    await db.flush()

    workspace = Workspace(
        name=f"{user.full_name.split()[0]}'s Workspace",
        slug=_slugify(user.full_name),
        owner_id=user.id,
        settings_json={},
    )
    db.add(workspace)
    await db.flush()

    db.add(WorkspaceMember(workspace_id=workspace.id, user_id=user.id, role="owner"))
    db.add(
        UserPreference(
            user_id=user.id,
            theme="dark",
            default_model_preference="auto",
            default_workspace_id=workspace.id,
            show_routing_metadata=True,
            stream_responses=True,
        )
    )
    db.add(
        RoutingRule(
            workspace_id=workspace.id,
            name="Default Cost-Optimal Policy",
            description="Routes simple tasks to Local, moderate tasks to Balanced, and deep reasoning/code to Premium.",
            is_enabled=True,
            priority=100,
            local_max_complexity=settings.DEFAULT_LOCAL_MAX_COMPLEXITY,
            balanced_max_complexity=settings.DEFAULT_BALANCED_MAX_COMPLEXITY,
            max_escalations=settings.DEFAULT_MAX_ESCALATIONS,
            min_quality_score=0.65,
            enable_task_splitting=True,
        )
    )
    db.add(
        AuditLog(
            user_id=user.id,
            workspace_id=workspace.id,
            action="user.registered",
            resource_type="user",
            resource_id=user.id,
            ip_address=request.client.host if request.client else None,
        )
    )
    await db.commit()
    await db.refresh(user)

    token = create_access_token(user.id)
    response.set_cookie(
        key="routex_access_token",
        value=token,
        httponly=True,
        secure=settings.COOKIE_SECURE,
        samesite=settings.COOKIE_SAMESITE,
        max_age=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
    )
    return {
        "access_token": token,
        "token_type": "bearer",
        "expires_in": settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        "user": UserOut.model_validate(user).model_dump(),
        "default_workspace_id": workspace.id,
    }


@router.post(
    "/login",
    response_model=dict,
    dependencies=[Depends(rate_limit_dependency(settings.AUTH_RATE_LIMIT_PER_MINUTE, "auth_login"))],
)
async def login(payload: UserLogin, request: Request, response: Response, db: AsyncSession = Depends(get_db)):
    email = payload.email.lower().strip()
    res = await db.execute(select(User).where(User.email == email))
    user = res.scalar_one_or_none()
    if not user or not verify_password(payload.password, user.hashed_password):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
        )
    if not user.is_active:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Account is disabled.")

    db.add(
        AuditLog(
            user_id=user.id,
            action="user.login",
            resource_type="user",
            resource_id=user.id,
            ip_address=request.client.host if request.client else None,
        )
    )
    await db.commit()

    token = create_access_token(user.id)
    response.set_cookie(
        key="routex_access_token",
        value=token,
        httponly=True,
        secure=settings.COOKIE_SECURE,
        samesite=settings.COOKIE_SAMESITE,
        max_age=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
    )
    return {
        "access_token": token,
        "token_type": "bearer",
        "expires_in": settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        "user": UserOut.model_validate(user).model_dump(),
    }


@router.post("/logout")
async def logout(request: Request, response: Response):
    auth_header = request.headers.get("Authorization", "")
    token = None
    if auth_header.lower().startswith("bearer "):
        token = auth_header[7:].strip()
    elif "routex_access_token" in request.cookies:
        token = request.cookies.get("routex_access_token")

    if token:
        payload = decode_token(token)
        if payload and payload.get("jti"):
            await cache_client.set_json(
                f"revoked_jti:{payload['jti']}",
                True,
                ttl_seconds=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
            )

    response.delete_cookie("routex_access_token")
    return {"status": "signed_out"}


@router.get("/me", response_model=UserOut)
async def me(current_user: User = Depends(get_current_user)):
    return current_user


@router.post(
    "/password-reset/request",
    dependencies=[Depends(rate_limit_dependency(10, "pwd_reset"))],
)
async def request_password_reset(payload: PasswordResetRequest, db: AsyncSession = Depends(get_db)):
    email = payload.email.lower().strip()
    res = await db.execute(select(User).where(User.email == email))
    user = res.scalar_one_or_none()
    dev_token = None
    if user:
        raw_token, token_hash = generate_reset_token()
        db.add(
            PasswordResetToken(
                user_id=user.id,
                token_hash=token_hash,
                expires_at=datetime.now(timezone.utc) + timedelta(hours=1),
            )
        )
        await db.commit()
        if settings.ENVIRONMENT in ("development", "test"):
            dev_token = raw_token

    resp: dict = {
        "message": "If an account exists for that email, password reset instructions have been generated.",
    }
    if dev_token:
        resp["dev_reset_token"] = dev_token
    return resp


@router.post("/password-reset/confirm")
async def confirm_password_reset(payload: PasswordResetConfirm, db: AsyncSession = Depends(get_db)):
    token_hash = hash_token(payload.token)
    res = await db.execute(
        select(PasswordResetToken).where(
            PasswordResetToken.token_hash == token_hash,
            PasswordResetToken.used_at.is_(None),
        )
    )
    record = res.scalar_one_or_none()
    now = datetime.now(timezone.utc)
    if not record:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid or expired reset token.")

    expires_at = record.expires_at
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)
    if expires_at < now:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Reset token has expired.")

    user_res = await db.execute(select(User).where(User.id == record.user_id))
    user = user_res.scalar_one_or_none()
    if not user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found.")

    user.hashed_password = hash_password(payload.new_password)
    record.used_at = now
    await db.commit()
    return {"message": "Password has been reset successfully."}

