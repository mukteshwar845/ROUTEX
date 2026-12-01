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


class GeminiProvider(BaseLLMProvider):
    provider_name = "gemini"

    def __init__(self, base_url: str | None = None, api_key: str | None = None) -> None:
        super().__init__(base_url or settings.GEMINI_BASE_URL)
        self.api_key = api_key if api_key is not None else settings.GEMINI_API_KEY

    def _require_key(self) -> str:
        if not self.api_key:
            raise ProviderError(
                "Gemini API key not configured.",
                provider=self.provider_name,
                not_configured=True,
            )
        return self.api_key

    def _build_payload(
        self, messages: list[ChatMessageInput], temperature: float, max_tokens: int | None
    ) -> dict[str, Any]:
        system_parts: list[str] = []
        contents: list[dict[str, Any]] = []
        for msg in messages:
            if msg.role == "system":
                system_parts.append(msg.content)
                continue
            role = "model" if msg.role == "assistant" else "user"
            parts: list[dict[str, Any]] = [{"text": msg.content}]
            for img in msg.images:
                mime_type = "image/png"
                data = img
                if img.startswith("data:") and ";base64," in img:
                    header, data = img.split(";base64,", 1)
                    mime_type = header.replace("data:", "")
                parts.append({"inline_data": {"mime_type": mime_type, "data": data}})
            contents.append({"role": role, "parts": parts})

        payload: dict[str, Any] = {
            "contents": contents,
            "generationConfig": {"temperature": temperature},
        }
        if max_tokens is not None:
            payload["generationConfig"]["maxOutputTokens"] = max_tokens
        if system_parts:
            payload["systemInstruction"] = {"parts": [{"text": "\n\n".join(system_parts)}]}
        return payload

    async def health_check(self) -> ProviderHealth:
        if not self.api_key:
            return ProviderHealth(status="not_configured", error="GEMINI_API_KEY is not set")
        start = time.perf_counter()
        try:
            async with httpx.AsyncClient(timeout=8.0) as client:
                resp = await client.get(
                    f"{self.base_url}/models",
                    params={"key": self.api_key},
                )
                latency = (time.perf_counter() - start) * 1000
                if resp.status_code in (400, 401, 403):
                    return ProviderHealth(
                        status="unavailable", latency_ms=latency, error=f"Auth/Key error ({resp.status_code})"
                    )
                if resp.status_code != 200:
                    return ProviderHealth(
                        status="unavailable", latency_ms=latency, error=f"HTTP {resp.status_code}"
                    )
                data = resp.json()
                models = [
                    m["name"].replace("models/", "")
                    for m in data.get("models", [])
                    if "name" in m
                ]
                self.circuit_breaker.record_success()
                return ProviderHealth(status="connected", available_models=models, latency_ms=latency)
        except Exception as exc:
            return ProviderHealth(status="unavailable", error=f"Gemini unreachable: {exc}")

    async def list_models(self) -> list[dict[str, Any]]:
        health = await self.health_check()
        if health.status != "connected":
            return []
        return [{"model_identifier": m, "display_name": m} for m in health.available_models]

    async def chat_completion(
        self,
        model: str,
        messages: list[ChatMessageInput],
        temperature: float = 0.7,
        max_tokens: int | None = None,
    ) -> ProviderResponse:
        key = self._require_key()

        async def _call():
            start = time.perf_counter()
            payload = self._build_payload(messages, temperature, max_tokens)
            async with httpx.AsyncClient(timeout=self.timeout) as client:
                resp = await client.post(
                    f"{self.base_url}/models/{model}:generateContent",
                    params={"key": key},
                    json=payload,
                )
                if resp.status_code in (429, 500, 502, 503, 504):
                    raise ProviderError(
                        f"Gemini transient HTTP {resp.status_code}",
                        provider=self.provider_name,
                        status_code=resp.status_code,
                        retryable=True,
                    )
                if resp.status_code != 200:
                    raise ProviderError(
                        f"Gemini HTTP {resp.status_code}: {resp.text[:300]}",
                        provider=self.provider_name,
                        status_code=resp.status_code,
                        retryable=False,
                    )
                data = resp.json()
                latency = (time.perf_counter() - start) * 1000
                candidates = data.get("candidates") or [{}]
                parts = (candidates[0].get("content") or {}).get("parts") or []
                content = "".join(p.get("text", "") for p in parts)
                usage = data.get("usageMetadata") or {}
                in_tok = int(usage.get("promptTokenCount") or 0)
                out_tok = int(usage.get("candidatesTokenCount") or 0)
                source = "provider_reported" if (in_tok or out_tok) else "estimated"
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
                    finish_reason=candidates[0].get("finishReason"),
                    usage_source=source,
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
        key = self._require_key()
        payload = self._build_payload(messages, temperature, max_tokens)
        in_est = sum(estimate_token_count(m.content) for m in messages)
        accumulated = ""
        reported_in = 0
        reported_out = 0
        finish_reason: str | None = None

        try:
            async with httpx.AsyncClient(timeout=self.timeout) as client:
                async with client.stream(
                    "POST",
                    f"{self.base_url}/models/{model}:streamGenerateContent",
                    params={"key": key, "alt": "sse"},
                    json=payload,
                ) as resp:
                    if resp.status_code != 200:
                        body = await resp.aread()
                        raise ProviderError(
                            f"Gemini stream HTTP {resp.status_code}: {body.decode('utf-8', 'ignore')[:300]}",
                            provider=self.provider_name,
                            status_code=resp.status_code,
                            retryable=resp.status_code in (429, 500, 502, 503, 504),
                        )
                    self.circuit_breaker.record_success()
                    async for raw_line in resp.aiter_lines():
                        if cancel_event and cancel_event.is_set():
                            break
                        line = raw_line.strip()
                        if not line.startswith("data:"):
                            continue
                        chunk = json.loads(line[5:].strip())
                        usage = chunk.get("usageMetadata") or {}
                        if usage:
                            reported_in = int(usage.get("promptTokenCount") or reported_in)
                            reported_out = int(usage.get("candidatesTokenCount") or reported_out)
                        candidates = chunk.get("candidates") or []
                        if candidates:
                            parts = (candidates[0].get("content") or {}).get("parts") or []
                            delta = "".join(p.get("text", "") for p in parts)
                            if candidates[0].get("finishReason"):
                                finish_reason = candidates[0]["finishReason"]
                            if delta:
                                accumulated += delta
                                yield StreamChunk(delta=delta, done=False)

            in_tok = reported_in or in_est
            out_tok = reported_out or estimate_token_count(accumulated)
            source = "provider_reported" if (reported_in or reported_out) else "estimated"
            yield StreamChunk(
                delta="",
                done=True,
                input_tokens=in_tok,
                output_tokens=out_tok,
                total_tokens=in_tok + out_tok,
                finish_reason=finish_reason,
                usage_source=source,
            )
        except ProviderError:
            self.circuit_breaker.record_failure()
            raise
        except Exception as exc:
            self.circuit_breaker.record_failure()
            raise ProviderError(
                f"Gemini streaming failed: {exc}",
                provider=self.provider_name,
                retryable=True,
            ) from exc

