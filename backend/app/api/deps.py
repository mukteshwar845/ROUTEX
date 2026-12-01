from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.redis import cache_client
from app.core.security import decode_token
from app.db.session import get_db
from app.models.entities import User, Workspace, WorkspaceMember

bearer_scheme = HTTPBearer(auto_error=False)


async def get_current_user(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: AsyncSession = Depends(get_db),
) -> User:
    token: str | None = None
    if credentials and credentials.scheme.lower() == "bearer":
        token = credentials.credentials
    elif "routex_access_token" in request.cookies:
        token = request.cookies.get("routex_access_token")

    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required",
        )

    payload = decode_token(token)
    if not payload or payload.get("type") != "access" or not payload.get("sub"):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired token",
        )

    # Check token revocation list if present
    jti = payload.get("jti")
    if jti and await cache_client.get_json(f"revoked_jti:{jti}"):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Session has been signed out")

    user_res = await db.execute(select(User).where(User.id == payload["sub"]))
    user = user_res.scalar_one_or_none()
    if not user or not user.is_active:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User not found or inactive")
    return user


async def get_user_workspace(
    workspace_id: str | None,
    user: User,
    db: AsyncSession,
) -> Workspace:
    if workspace_id:
        res = await db.execute(
            select(Workspace)
            .outerjoin(WorkspaceMember, WorkspaceMember.workspace_id == Workspace.id)
            .where(
                Workspace.id == workspace_id,
                (Workspace.owner_id == user.id) | (WorkspaceMember.user_id == user.id),
            )
        )
        ws = res.scalars().first()
        if not ws:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Workspace access denied")
        return ws

    res = await db.execute(
        select(Workspace)
        .where(Workspace.owner_id == user.id)
        .order_by(Workspace.created_at.asc())
    )
    ws = res.scalars().first()
    if not ws:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="No workspace found for user")
    return ws


def rate_limit_dependency(limit: int = 60, scope: str = "api"):
    async def _check(request: Request):
        client_ip = request.client.host if request.client else "unknown"
        bucket = f"{scope}:{client_ip}"
        allowed, remaining = await cache_client.check_rate_limit(bucket, limit=limit, window_seconds=60)
        if not allowed:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Rate limit exceeded. Please wait before retrying.",
                headers={"X-RateLimit-Remaining": str(remaining)},
            )

    return _check

