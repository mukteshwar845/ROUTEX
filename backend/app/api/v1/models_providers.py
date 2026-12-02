from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user
from app.core.config import settings
from app.db.session import get_db
from app.models.entities import LLMModel, ModelProvider, User
from app.providers.registry import provider_registry
from app.schemas.api import (
    ModelCreateRequest,
    ModelUpdateRequest,
    ProviderCreateRequest,
    ProviderCredentialsRequest,
    ProviderUpdateRequest,
)

router = APIRouter(tags=["models_and_providers"])


def _sanitize_provider_error(err: str | None) -> str | None:
    if not err:
        return None
    lowered = err.lower()
    if "api_key" in lowered or "environment variable" in lowered or "not set" in lowered:
        return "Provider is not active on this server."
    if "http://" in lowered or "https://" in lowered:
        return "Provider endpoint is currently unreachable."
    return err


def _serialize_provider(p: ModelProvider) -> dict:
    has_key = True
    if p.api_key_env_var:
        has_key = bool(getattr(settings, p.api_key_env_var, None)) or provider_registry.has_runtime_key(
            p.name
        )
    return {
        "id": p.id,
        "name": p.name,
        "display_name": p.display_name,
        "provider_type": p.provider_type,
        "api_key_configured": has_key,
        "is_enabled": p.is_enabled,
        "status": p.status,
        "last_checked_at": p.last_checked_at,
        "last_error": _sanitize_provider_error(p.last_error),
    }


def _serialize_model(m: LLMModel, p: ModelProvider) -> dict:
    return {
        "id": m.id,
        "provider_id": m.provider_id,
        "provider_name": p.name,
        "provider_display_name": p.display_name,
        "provider_status": p.status,
        "model_identifier": m.model_identifier,
        "display_name": m.display_name,
        "tier": m.tier,
        "capabilities": m.capabilities_json or [],
        "context_window": m.context_window,
        "input_price_per_1m": m.input_price_per_1m,
        "output_price_per_1m": m.output_price_per_1m,
        "pricing_source": m.pricing_source,
        "avg_latency_ms": m.avg_latency_ms,
        "quality_score_prior": m.quality_score_prior,
        "is_available": m.is_available and p.status == "connected",
        "is_enabled": m.is_enabled,
    }


@router.get("/providers")
async def list_providers(
    refresh: bool = False,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(select(ModelProvider).order_by(ModelProvider.name.asc()))
    providers = res.scalars().all()
    if refresh:
        for p in providers:
            if p.is_enabled:
                await provider_registry.sync_provider_health(db, p)
    return [_serialize_provider(p) for p in providers]


@router.post("/providers/{provider_id}/test")
async def test_provider_connection(
    provider_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(select(ModelProvider).where(ModelProvider.id == provider_id))
    provider = res.scalar_one_or_none()
    if not provider:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Provider not found.")
    health = await provider_registry.sync_provider_health(db, provider)
    return {
        "provider": _serialize_provider(provider),
        "health": {
            "status": health.status,
            "available_models": health.available_models,
            "latency_ms": health.latency_ms,
            "error": health.error,
        },
    }


@router.post("/providers", status_code=status.HTTP_201_CREATED)
async def create_provider(
    payload: ProviderCreateRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    existing = await db.execute(select(ModelProvider).where(ModelProvider.name == payload.name))
    if existing.scalar_one_or_none():
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Provider name already exists.")
    provider = ModelProvider(
        name=payload.name,
        display_name=payload.display_name,
        provider_type=payload.provider_type,
        base_url=payload.base_url,
        api_key_env_var=payload.api_key_env_var,
        is_enabled=True,
        status="not_checked",
    )
    db.add(provider)
    await db.commit()
    await db.refresh(provider)
    await provider_registry.sync_provider_health(db, provider)
    return _serialize_provider(provider)


@router.patch("/providers/{provider_id}")
async def update_provider(
    provider_id: str,
    payload: ProviderUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(select(ModelProvider).where(ModelProvider.id == provider_id))
    provider = res.scalar_one_or_none()
    if not provider:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Provider not found.")
    updates = payload.model_dump(exclude_unset=True)
    for k, v in updates.items():
        setattr(provider, k, v)
    if "base_url" in updates:
        provider_registry.invalidate(provider.name)

    if not provider.is_enabled:
        provider.status = "disabled"
        provider.last_error = "Disabled by administrator"
        m_res = await db.execute(select(LLMModel).where(LLMModel.provider_id == provider.id))
        for m in m_res.scalars().all():
            m.is_available = False
        await db.commit()
        await db.refresh(provider)
    else:
        await db.commit()
        await db.refresh(provider)
        await provider_registry.sync_provider_health(db, provider)
    return _serialize_provider(provider)


@router.post("/providers/{provider_id}/credentials")
async def configure_provider_credentials(
    provider_id: str,
    payload: ProviderCredentialsRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(select(ModelProvider).where(ModelProvider.id == provider_id))
    provider = res.scalar_one_or_none()
    if not provider:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Provider not found.")

    if payload.base_url:
        provider.base_url = payload.base_url.strip()
        provider_registry.invalidate(provider.name)
    if payload.api_key is not None:
        provider_registry.set_runtime_key(provider.name, payload.api_key)
    provider.is_enabled = True
    await db.commit()

    health = await provider_registry.sync_provider_health(db, provider)
    return {
        "provider": _serialize_provider(provider),
        "health": {
            "status": health.status,
            "available_models": health.available_models,
            "latency_ms": health.latency_ms,
            "error": health.error,
        },
    }


@router.get("/models")
async def list_models(
    tier: str | None = None,
    available_only: bool = False,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    stmt = (
        select(LLMModel, ModelProvider)
        .join(ModelProvider, LLMModel.provider_id == ModelProvider.id)
        .order_by(LLMModel.tier.asc(), LLMModel.input_price_per_1m.asc())
    )
    if tier:
        stmt = stmt.where(LLMModel.tier == tier)
    if available_only:
        stmt = stmt.where(LLMModel.is_available.is_(True), ModelProvider.status == "connected")
    res = await db.execute(stmt)
    return [_serialize_model(m, p) for m, p in res.all()]


@router.post("/models", status_code=status.HTTP_201_CREATED)
async def create_model(
    payload: ModelCreateRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    p_res = await db.execute(select(ModelProvider).where(ModelProvider.id == payload.provider_id))
    provider = p_res.scalar_one_or_none()
    if not provider:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Provider not found.")

    model = LLMModel(
        provider_id=provider.id,
        model_identifier=payload.model_identifier,
        display_name=payload.display_name,
        tier=payload.tier,
        capabilities_json=payload.capabilities_json,
        context_window=payload.context_window,
        input_price_per_1m=payload.input_price_per_1m,
        output_price_per_1m=payload.output_price_per_1m,
        pricing_source="user_configured",
        is_available=provider.status == "connected",
        is_enabled=True,
    )
    db.add(model)
    await db.commit()
    await db.refresh(model)
    return _serialize_model(model, provider)


@router.patch("/models/{model_id}")
async def update_model(
    model_id: str,
    payload: ModelUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(
        select(LLMModel, ModelProvider)
        .join(ModelProvider, LLMModel.provider_id == ModelProvider.id)
        .where(LLMModel.id == model_id)
    )
    row = res.first()
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Model not found.")
    model, provider = row

    updates = payload.model_dump(exclude_unset=True)
    for k, v in updates.items():
        setattr(model, k, v)
    if "input_price_per_1m" in updates or "output_price_per_1m" in updates:
        model.pricing_source = "admin_updated"
    await db.commit()
    await db.refresh(model)
    return _serialize_model(model, provider)

