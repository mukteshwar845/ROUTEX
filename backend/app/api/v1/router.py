from fastapi import APIRouter

from app.api.v1 import (
    analytics_benchmarks,
    auth,
    chat,
    conversations,
    files,
    models_providers,
    router_rules,
    users_workspaces,
)

api_router = APIRouter(prefix="/api/v1")
api_router.include_router(auth.router)
api_router.include_router(users_workspaces.router)
api_router.include_router(conversations.router)
api_router.include_router(chat.router)
api_router.include_router(files.router)
api_router.include_router(models_providers.router)
api_router.include_router(router_rules.router)
api_router.include_router(analytics_benchmarks.router)

