from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.models.entities import LLMModel, ModelProvider

DEFAULT_PROVIDERS = [
    {
        "name": "ollama",
        "display_name": "Ollama (Local)",
        "provider_type": "ollama",
        "base_url": settings.OLLAMA_BASE_URL,
        "api_key_env_var": None,
        "is_enabled": settings.OLLAMA_ENABLED,
        "status": "not_checked",
    },
    {
        "name": "openai",
        "display_name": "OpenAI",
        "provider_type": "openai",
        "base_url": settings.OPENAI_BASE_URL,
        "api_key_env_var": "OPENAI_API_KEY",
        "is_enabled": True,
        "status": "not_checked" if settings.OPENAI_API_KEY else "not_configured",
    },
    {
        "name": "anthropic",
        "display_name": "Anthropic",
        "provider_type": "anthropic",
        "base_url": settings.ANTHROPIC_BASE_URL,
        "api_key_env_var": "ANTHROPIC_API_KEY",
        "is_enabled": True,
        "status": "not_checked" if settings.ANTHROPIC_API_KEY else "not_configured",
    },
    {
        "name": "gemini",
        "display_name": "Google Gemini",
        "provider_type": "gemini",
        "base_url": settings.GEMINI_BASE_URL,
        "api_key_env_var": "GEMINI_API_KEY",
        "is_enabled": True,
        "status": "not_checked" if settings.GEMINI_API_KEY else "not_configured",
    },
    {
        "name": "openrouter",
        "display_name": "OpenRouter",
        "provider_type": "openrouter",
        "base_url": settings.OPENROUTER_BASE_URL,
        "api_key_env_var": "OPENROUTER_API_KEY",
        "is_enabled": True,
        "status": "not_checked" if settings.OPENROUTER_API_KEY else "not_configured",
    },
]

# Configurable initial catalog. Prices can be updated via /api/v1/models/{id}.
# Availability starts False until a real provider health/model check succeeds.
DEFAULT_MODELS = [
    {
        "provider_name": "ollama",
        "model_identifier": "llama3.2:3b",
        "display_name": "Llama 3.2 3B (Local)",
        "tier": "local",
        "capabilities": ["chat", "extraction", "classification", "formatting"],
        "context_window": 128000,
        "input_price_per_1m": 0.0,
        "output_price_per_1m": 0.0,
        "quality_score_prior": 0.72,
    },
    {
        "provider_name": "ollama",
        "model_identifier": "qwen2.5-coder:7b",
        "display_name": "Qwen 2.5 Coder 7B (Local)",
        "tier": "local",
        "capabilities": ["chat", "code", "extraction", "formatting", "json_mode"],
        "context_window": 32768,
        "input_price_per_1m": 0.0,
        "output_price_per_1m": 0.0,
        "quality_score_prior": 0.78,
    },
    {
        "provider_name": "openai",
        "model_identifier": "gpt-4o-mini",
        "display_name": "GPT-4o mini",
        "tier": "balanced",
        "capabilities": ["chat", "code", "summarization", "extraction", "json_mode", "vision", "long_context"],
        "context_window": 128000,
        "input_price_per_1m": 0.15,
        "output_price_per_1m": 0.60,
        "quality_score_prior": 0.85,
    },
    {
        "provider_name": "openai",
        "model_identifier": "gpt-4o",
        "display_name": "GPT-4o",
        "tier": "premium",
        "capabilities": ["chat", "code", "reasoning", "summarization", "vision", "json_mode", "long_context"],
        "context_window": 128000,
        "input_price_per_1m": 2.50,
        "output_price_per_1m": 10.00,
        "quality_score_prior": 0.94,
    },
    {
        "provider_name": "anthropic",
        "model_identifier": "claude-3-5-haiku-latest",
        "display_name": "Claude 3.5 Haiku",
        "tier": "balanced",
        "capabilities": ["chat", "code", "summarization", "extraction", "long_context"],
        "context_window": 200000,
        "input_price_per_1m": 0.80,
        "output_price_per_1m": 4.00,
        "quality_score_prior": 0.86,
    },
    {
        "provider_name": "anthropic",
        "model_identifier": "claude-3-7-sonnet-latest",
        "display_name": "Claude 3.7 Sonnet",
        "tier": "premium",
        "capabilities": ["chat", "code", "reasoning", "summarization", "vision", "long_context"],
        "context_window": 200000,
        "input_price_per_1m": 3.00,
        "output_price_per_1m": 15.00,
        "quality_score_prior": 0.96,
    },
    {
        "provider_name": "gemini",
        "model_identifier": "gemini-flash-lite-latest",
        "display_name": "Gemini Flash-Lite Latest",
        "tier": "balanced",
        "capabilities": ["chat", "code", "summarization", "extraction", "vision", "json_mode", "long_context"],
        "context_window": 1000000,
        "input_price_per_1m": 0.075,
        "output_price_per_1m": 0.30,
        "quality_score_prior": 0.85,
    },
    {
        "provider_name": "gemini",
        "model_identifier": "gemini-3.1-flash-lite",
        "display_name": "Gemini 3.1 Flash Lite",
        "tier": "balanced",
        "capabilities": ["chat", "code", "summarization", "extraction", "vision", "json_mode", "long_context"],
        "context_window": 1000000,
        "input_price_per_1m": 0.10,
        "output_price_per_1m": 0.40,
        "quality_score_prior": 0.87,
    },
    {
        "provider_name": "gemini",
        "model_identifier": "gemini-3.8-flash",
        "display_name": "Gemini 3.8 Flash",
        "tier": "premium",
        "capabilities": ["chat", "code", "reasoning", "summarization", "vision", "json_mode", "long_context"],
        "context_window": 1000000,
        "input_price_per_1m": 0.30,
        "output_price_per_1m": 1.20,
        "quality_score_prior": 0.94,
    },
    {
        "provider_name": "openrouter",
        "model_identifier": "meta-llama/llama-3.3-70b-instruct",
        "display_name": "Llama 3.3 70B (OpenRouter)",
        "tier": "balanced",
        "capabilities": ["chat", "code", "summarization", "reasoning", "long_context"],
        "context_window": 131072,
        "input_price_per_1m": 0.12,
        "output_price_per_1m": 0.30,
        "quality_score_prior": 0.84,
    },
]


async def seed_providers_and_models(db: AsyncSession) -> None:
    providers_by_name: dict[str, ModelProvider] = {}
    for pdata in DEFAULT_PROVIDERS:
        res = await db.execute(select(ModelProvider).where(ModelProvider.name == pdata["name"]))
        provider = res.scalar_one_or_none()
        if not provider:
            provider = ModelProvider(**pdata)
            db.add(provider)
            await db.flush()
        providers_by_name[pdata["name"]] = provider

    for mdata in DEFAULT_MODELS:
        provider = providers_by_name[mdata["provider_name"]]
        res = await db.execute(
            select(LLMModel).where(
                LLMModel.provider_id == provider.id,
                LLMModel.model_identifier == mdata["model_identifier"],
            )
        )
        existing = res.scalar_one_or_none()
        if not existing:
            model = LLMModel(
                provider_id=provider.id,
                model_identifier=mdata["model_identifier"],
                display_name=mdata["display_name"],
                tier=mdata["tier"],
                capabilities_json=mdata["capabilities"],
                context_window=mdata["context_window"],
                input_price_per_1m=mdata["input_price_per_1m"],
                output_price_per_1m=mdata["output_price_per_1m"],
                pricing_source="configurable_default",
                quality_score_prior=mdata["quality_score_prior"],
                is_available=False,
                is_enabled=True,
            )
            db.add(model)

    # Disable deprecated Gemini models if present from an earlier seed
    if "gemini" in providers_by_name:
        deprecated_ids = ("gemini-2.0-flash", "gemini-2.5-pro")
        dep_res = await db.execute(
            select(LLMModel).where(
                LLMModel.provider_id == providers_by_name["gemini"].id,
                LLMModel.model_identifier.in_(deprecated_ids),
            )
        )
        for dep_model in dep_res.scalars().all():
            dep_model.is_enabled = False
            dep_model.is_available = False

    await db.commit()

