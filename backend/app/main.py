from contextlib import asynccontextmanager

from fastapi import FastAPI, Request, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import select, text

from app.api.v1.router import api_router
from app.core.config import settings
from app.core.logging import configure_logging, get_logger
from app.core.redis import cache_client
from app.db.seed import seed_providers_and_models
from app.db.session import AsyncSessionLocal, Base, engine
from app.models.entities import ModelProvider
from app.providers.registry import provider_registry

configure_logging()
logger = get_logger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI):
    logger.info("routex_startup", environment=settings.ENVIRONMENT)
    await cache_client.connect()

    # Ensure tables exist when running with local SQLite or first boot; Alembic handles production migrations
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    async with AsyncSessionLocal() as db:
        await seed_providers_and_models(db)
        # Check provider availability on startup without blocking if external services are offline
        res = await db.execute(select(ModelProvider).where(ModelProvider.is_enabled.is_(True)))
        for provider in res.scalars().all():
            try:
                await provider_registry.sync_provider_health(db, provider)
            except Exception as exc:
                logger.warning("startup_provider_check_failed", provider=provider.name, error=str(exc))

    yield

    await cache_client.disconnect()
    await engine.dispose()
    logger.info("routex_shutdown")


app = FastAPI(
    title="ROUTEX API",
    description="AI Conversational Workspace and Intelligent LLM Model Routing Platform",
    version=settings.APP_VERSION,
    docs_url="/docs" if settings.ENVIRONMENT != "production" else None,
    redoc_url="/redoc" if settings.ENVIRONMENT != "production" else None,
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "X-Requested-With"],
)


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception):
    logger.exception("unhandled_server_error", path=request.url.path, error=str(exc))
    detail = str(exc) if settings.ENVIRONMENT in ("development", "test") else "Internal server error"
    return JSONResponse(
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        content={"detail": detail},
    )


async def _health_payload():
    db_status = "connected"
    try:
        async with AsyncSessionLocal() as db:
            await db.execute(text("SELECT 1"))
    except Exception as exc:
        db_status = f"error: {exc}"

    redis_health = await cache_client.health()
    return {
        "status": "ok" if db_status == "connected" else "degraded",
        "app": settings.APP_NAME,
        "version": settings.APP_VERSION,
        "environment": settings.ENVIRONMENT,
        "database": db_status,
        "cache": redis_health,
    }


@app.get("/health", tags=["health"])
async def health():
    return await _health_payload()


@app.get("/api/v1/health", tags=["health"])
async def api_health():
    return await _health_payload()


app.include_router(api_router)

