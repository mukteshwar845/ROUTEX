import asyncio
import json
import time
from collections.abc import AsyncIterator
from typing import Any

import httpx

from app.core.config import settings
from app.providers.base import (
    BaseLLMProvider,
    ChatMessageInput,
    ProviderError,
    ProviderHealth,
    ProviderResponse,
    StreamChunk,
    estimate_token_count,
)


class OllamaProvider(BaseLLMProvider):
    provider_name = "ollama"

    def __init__(self, base_url: str | None = None) -> None:
        super().__init__(base_url or settings.OLLAMA_BASE_URL)

    def _format_messages(self, messages: list[ChatMessageInput]) -> list[dict[str, Any]]:
        formatted: list[dict[str, Any]] = []
        for msg in messages:
            entry: dict[str, Any] = {"role": msg.role, "content": msg.content}
            if msg.images:
                entry["images"] = [
                    img.split(",", 1)[-1] if img.startswith("data:") else img for img in msg.images
                ]
            formatted.append(entry)
        return formatted

    async def health_check(self) -> ProviderHealth:
        if not settings.OLLAMA_ENABLED:
            return ProviderHealth(status="not_configured", error="Ollama is disabled via OLLAMA_ENABLED=false")
        start = time.perf_counter()
        try:
            async with httpx.AsyncClient(timeout=5.0) as client:
                resp = await client.get(f"{self.base_url}/api/tags")
                latency = (time.perf_counter() - start) * 1000
                if resp.status_code != 200:
                    return ProviderHealth(
                        status="unavailable",
                        latency_ms=latency,
                        error=f"HTTP {resp.status_code} from Ollama",
                    )
                data = resp.json()
                models = [m["name"] for m in data.get("models", []) if "name" in m]
                self.circuit_breaker.record_success()
                return ProviderHealth(status="connected", available_models=models, latency_ms=latency)
        except Exception as exc:
            return ProviderHealth(
                status="unavailable",
                error=f"Ollama unreachable at {self.base_url}: {exc}",
            )

    async def list_models(self) -> list[dict[str, Any]]:
        health = await self.health_check()
        if health.status != "connected":
            return []
        return [{"model_identifier": m, "display_name": m, "tier": "local"} for m in health.available_models]

    async def chat_completion(
        self,
        model: str,
        messages: list[ChatMessageInput],
        temperature: float = 0.7,
        max_tokens: int | None = None,
    ) -> ProviderResponse:
        async def _call():
            start = time.perf_counter()
            payload: dict[str, Any] = {
                "model": model,
                "messages": self._format_messages(messages),
                "stream": False,
                "options": {"temperature": temperature},
            }
            if max_tokens is not None:
                payload["options"]["num_predict"] = max_tokens

            async with httpx.AsyncClient(timeout=self.timeout) as client:
                resp = await client.post(f"{self.base_url}/api/chat", json=payload)
                if resp.status_code >= 500:
                    raise ProviderError(
                        f"Ollama server error {resp.status_code}",
                        provider=self.provider_name,
                        status_code=resp.status_code,
                        retryable=True,
                    )
                if resp.status_code != 200:
                    raise ProviderError(
                        f"Ollama error {resp.status_code}: {resp.text[:300]}",
                        provider=self.provider_name,
                        status_code=resp.status_code,
                        retryable=False,
                    )
                data = resp.json()
                latency = (time.perf_counter() - start) * 1000
                content = data.get("message", {}).get("content", "")
                in_tok = int(data.get("prompt_eval_count") or 0)
                out_tok = int(data.get("eval_count") or 0)
                usage_source = "provider_reported" if (in_tok or out_tok) else "estimated"
                if not in_tok:
                    in_tok = sum(estimate_token_count(m.content) for m in messages)
                if not out_tok:
                    out_tok = estimate_token_count(content)
                return ProviderResponse(
                    content=content,
                    model=model,
                    provider=self.provider_name,
                    input_tokens=in_tok,
                    output_tokens=out_tok,
                    total_tokens=in_tok + out_tok,
                    latency_ms=latency,
                    finish_reason=data.get("done_reason"),
                    usage_source=usage_source,
                )

        return await self._with_retry(_call)

    async def stream_completion(
        self,
        model: str,
        messages: list[ChatMessageInput],
        temperature: float = 0.7,
        max_tokens: int | None = None,
        cancel_event: asyncio.Event | None = None,
    ) -> AsyncIterator[StreamChunk]:
        self._check_circuit()
        payload: dict[str, Any] = {
            "model": model,
            "messages": self._format_messages(messages),
            "stream": True,
            "options": {"temperature": temperature},
        }
        if max_tokens is not None:
            payload["options"]["num_predict"] = max_tokens

        in_est = sum(estimate_token_count(m.content) for m in messages)
        accumulated = ""

        try:
            async with httpx.AsyncClient(timeout=self.timeout) as client:
                async with client.stream("POST", f"{self.base_url}/api/chat", json=payload) as resp:
                    if resp.status_code != 200:
                        body = await resp.aread()
                        raise ProviderError(
                            f"Ollama stream error {resp.status_code}: {body.decode('utf-8', 'ignore')[:300]}",
                            provider=self.provider_name,
                            status_code=resp.status_code,
                            retryable=resp.status_code >= 500,
                        )
                    self.circuit_breaker.record_success()
                    async for line in resp.aiter_lines():
                        if cancel_event and cancel_event.is_set():
                            break
                        if not line.strip():
                            continue
                        chunk = json.loads(line)
                        delta = chunk.get("message", {}).get("content", "")
                        if delta:
                            accumulated += delta
                            yield StreamChunk(delta=delta, done=False)
                        if chunk.get("done"):
                            in_tok = int(chunk.get("prompt_eval_count") or in_est)
                            out_tok = int(chunk.get("eval_count") or estimate_token_count(accumulated))
                            source = (
                                "provider_reported"
                                if (chunk.get("prompt_eval_count") or chunk.get("eval_count"))
                                else "estimated"
                            )
                            yield StreamChunk(
                                delta="",
                                done=True,
                                input_tokens=in_tok,
                                output_tokens=out_tok,
                                total_tokens=in_tok + out_tok,
                                finish_reason=chunk.get("done_reason"),
                                usage_source=source,
                            )
                            return
        except ProviderError:
            self.circuit_breaker.record_failure()
            raise
        except Exception as exc:
            self.circuit_breaker.record_failure()
            raise ProviderError(
                f"Ollama streaming failed: {exc}",
                provider=self.provider_name,
                retryable=True,
            ) from exc

