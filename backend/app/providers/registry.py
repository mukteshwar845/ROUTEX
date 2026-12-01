from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.models.entities import LLMModel, ModelProvider
from app.providers.anthropic import AnthropicProvider
from app.providers.base import BaseLLMProvider, ProviderHealth
from app.providers.gemini import GeminiProvider
from app.providers.ollama import OllamaProvider
from app.providers.openai_compat import OpenAICompatibleProvider


class ProviderRegistry:
    def __init__(self) -> None:
        self._instances: dict[str, BaseLLMProvider] = {}
        self._runtime_keys: dict[str, str] = {}

    def set_runtime_key(self, provider_name: str, api_key: str | None) -> None:
        if api_key and api_key.strip():
            self._runtime_keys[provider_name] = api_key.strip()
        else:
            self._runtime_keys.pop(provider_name, None)
        self.invalidate(provider_name)

    def has_runtime_key(self, provider_name: str) -> bool:
        return bool(self._runtime_keys.get(provider_name))

    def invalidate(self, provider_name: str) -> None:
        stale = [k for k in self._instances if k.startswith(f"{provider_name}:")]
        for k in stale:
            self._instances.pop(k, None)

    def _resolve_key(self, provider_record: ModelProvider, env_attr: str | None) -> str | None:
        if provider_record.name in self._runtime_keys:
            return self._runtime_keys[provider_record.name]
        if env_attr:
            return getattr(settings, env_attr, None)
        return None

    def get_adapter(self, provider_record: ModelProvider) -> BaseLLMProvider:
        key = f"{provider_record.name}:{provider_record.base_url}"
        if key in self._instances:
            return self._instances[key]

        ptype = provider_record.provider_type
        if ptype == "ollama":
            adapter: BaseLLMProvider = OllamaProvider(base_url=provider_record.base_url)
        elif ptype == "openai":
            adapter = OpenAICompatibleProvider(
                provider_name="openai",
                base_url=provider_record.base_url,
                api_key=self._resolve_key(provider_record, "OPENAI_API_KEY"),
            )
        elif ptype == "openrouter":
            adapter = OpenAICompatibleProvider(
                provider_name="openrouter",
                base_url=provider_record.base_url,
                api_key=self._resolve_key(provider_record, "OPENROUTER_API_KEY"),
                extra_headers={"HTTP-Referer": settings.FRONTEND_URL, "X-Title": "ROUTEX"},
            )
        elif ptype == "anthropic":
            adapter = AnthropicProvider(
                base_url=provider_record.base_url,
                api_key=self._resolve_key(provider_record, "ANTHROPIC_API_KEY"),
            )
        elif ptype == "gemini":
            adapter = GeminiProvider(
                base_url=provider_record.base_url,
                api_key=self._resolve_key(provider_record, "GEMINI_API_KEY"),
            )
        else:
            raise ValueError(f"Unsupported provider type: {ptype}")

        self._instances[key] = adapter
        return adapter

    async def sync_provider_health(
        self, db: AsyncSession, provider_record: ModelProvider
    ) -> ProviderHealth:
        adapter = self.get_adapter(provider_record)
        health = await adapter.health_check()
        provider_record.status = health.status
        provider_record.last_checked_at = datetime.now(timezone.utc)
        provider_record.last_error = health.error

        res = await db.execute(select(LLMModel).where(LLMModel.provider_id == provider_record.id))
        existing_models = res.scalars().all()
        available_set = set(health.available_models)

        if health.status == "connected":
            if provider_record.provider_type == "ollama":
                existing_ids = {m.model_identifier for m in existing_models}
                for m in existing_models:
                    m.is_available = m.model_identifier in available_set
                # Dynamically register newly pulled Ollama models
                for model_id in health.available_models:
                    if model_id not in existing_ids:
                        caps = ["chat", "extraction", "formatting"]
                        if "coder" in model_id.lower() or "code" in model_id.lower():
                            caps.append("code")
                        if "vision" in model_id.lower() or "llava" in model_id.lower():
                            caps.append("vision")
                        db.add(
                            LLMModel(
                                provider_id=provider_record.id,
                                model_identifier=model_id,
                                display_name=f"{model_id} (Local)",
                                tier="local",
                                capabilities_json=caps,
                                context_window=32768,
                                input_price_per_1m=0.0,
                                output_price_per_1m=0.0,
                                pricing_source="local_zero_cost",
                                quality_score_prior=0.75,
                                is_available=True,
                                is_enabled=True,
                            )
                        )
            else:
                for m in existing_models:
                    if available_set:
                        m.is_available = (
                            m.model_identifier in available_set
                            or m.model_identifier.replace("-latest", "") in available_set
                            or any(a.startswith(m.model_identifier.replace("-latest", "")) for a in available_set)
                        )
                    else:
                        m.is_available = True
        else:
            for m in existing_models:
                m.is_available = False

        await db.commit()
        return health


provider_registry = ProviderRegistry()

