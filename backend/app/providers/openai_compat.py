import asyncio
import json
import time
from collections.abc import AsyncIterator
from typing import Any

import httpx

from app.providers.base import (
    BaseLLMProvider,
    ChatMessageInput,
    ProviderError,
    ProviderHealth,
    ProviderResponse,
    StreamChunk,
    estimate_token_count,
)


class OpenAICompatibleProvider(BaseLLMProvider):
    """Works with OpenAI, OpenRouter, Groq, Together, vLLM, and any OpenAI-compatible API."""

    def __init__(
        self,
        provider_name: str,
        base_url: str,
        api_key: str | None,
        extra_headers: dict[str, str] | None = None,
    ) -> None:
        super().__init__(base_url)
        self.provider_name = provider_name
        self.api_key = api_key
        self.extra_headers = extra_headers or {}

    def _headers(self) -> dict[str, str]:
        if not self.api_key:
            raise ProviderError(
                f"API key not configured for provider '{self.provider_name}'.",
                provider=self.provider_name,
                not_configured=True,
            )
        headers = {
            "Authorization": f"Bearer {self.api_key}",
            "Content-Type": "application/json",
        }
        headers.update(self.extra_headers)
        return headers

    def _format_messages(self, messages: list[ChatMessageInput]) -> list[dict[str, Any]]:
        formatted: list[dict[str, Any]] = []
        for msg in messages:
            if msg.images and msg.role == "user":
                parts: list[dict[str, Any]] = [{"type": "text", "text": msg.content}]
                for img in msg.images:
                    url = img if img.startswith("data:") else f"data:image/png;base64,{img}"
                    parts.append({"type": "image_url", "image_url": {"url": url}})
                formatted.append({"role": msg.role, "content": parts})
            else:
                formatted.append({"role": msg.role, "content": msg.content})
        return formatted

    async def health_check(self) -> ProviderHealth:
        if not self.api_key:
            return ProviderHealth(
                status="not_configured",
                error=f"Missing API key environment variable for {self.provider_name}",
            )
        start = time.perf_counter()
        try:
            async with httpx.AsyncClient(timeout=8.0) as client:
                resp = await client.get(f"{self.base_url}/models", headers=self._headers())
                latency = (time.perf_counter() - start) * 1000
                if resp.status_code in (401, 403):
                    return ProviderHealth(
                        status="unavailable",
                        latency_ms=latency,
                        error=f"Authentication failed ({resp.status_code})",
                    )
                if resp.status_code != 200:
                    return ProviderHealth(
                        status="unavailable",
                        latency_ms=latency,
                        error=f"HTTP {resp.status_code} from {self.provider_name}",
                    )
                data = resp.json()
                models = [m["id"] for m in data.get("data", []) if "id" in m]
                self.circuit_breaker.record_success()
                return ProviderHealth(status="connected", available_models=models, latency_ms=latency)
        except Exception as exc:
            return ProviderHealth(status="unavailable", error=f"{self.provider_name} unreachable: {exc}")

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
        async def _call():
            start = time.perf_counter()
            payload: dict[str, Any] = {
                "model": model,
                "messages": self._format_messages(messages),
                "temperature": temperature,
                "stream": False,
            }
            if max_tokens is not None:
                payload["max_tokens"] = max_tokens

            async with httpx.AsyncClient(timeout=self.timeout) as client:
                resp = await client.post(
                    f"{self.base_url}/chat/completions",
                    headers=self._headers(),
                    json=payload,
                )
                if resp.status_code in (429, 500, 502, 503, 504):
                    raise ProviderError(
                        f"{self.provider_name} transient HTTP {resp.status_code}",
                        provider=self.provider_name,
                        status_code=resp.status_code,
                        retryable=True,
                    )
                if resp.status_code != 200:
                    raise ProviderError(
                        f"{self.provider_name} HTTP {resp.status_code}: {resp.text[:300]}",
                        provider=self.provider_name,
                        status_code=resp.status_code,
                        retryable=False,
                    )
                data = resp.json()
                latency = (time.perf_counter() - start) * 1000
                choice = (data.get("choices") or [{}])[0]
                content = choice.get("message", {}).get("content", "") or ""
                usage = data.get("usage") or {}
                in_tok = int(usage.get("prompt_tokens") or 0)
                out_tok = int(usage.get("completion_tokens") or 0)
                source = "provider_reported" if (in_tok or out_tok) else "estimated"
                if not in_tok:
                    in_tok = sum(estimate_token_count(m.content) for m in messages)
                if not out_tok:
                    out_tok = estimate_token_count(content)
                return ProviderResponse(
                    content=content,
                    model=data.get("model") or model,
                    provider=self.provider_name,
                    input_tokens=in_tok,
                    output_tokens=out_tok,
                    total_tokens=in_tok + out_tok,
                    latency_ms=latency,
                    finish_reason=choice.get("finish_reason"),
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
        headers = self._headers()
        payload: dict[str, Any] = {
            "model": model,
            "messages": self._format_messages(messages),
            "temperature": temperature,
            "stream": True,
            "stream_options": {"include_usage": True},
        }
        if max_tokens is not None:
            payload["max_tokens"] = max_tokens

        in_est = sum(estimate_token_count(m.content) for m in messages)
        accumulated = ""
        reported_in = 0
        reported_out = 0
        finish_reason: str | None = None

        try:
            async with httpx.AsyncClient(timeout=self.timeout) as client:
                async with client.stream(
                    "POST",
                    f"{self.base_url}/chat/completions",
                    headers=headers,
                    json=payload,
                ) as resp:
                    if resp.status_code != 200:
                        body = await resp.aread()
                        raise ProviderError(
                            f"{self.provider_name} stream HTTP {resp.status_code}: {body.decode('utf-8', 'ignore')[:300]}",
                            provider=self.provider_name,
                            status_code=resp.status_code,
                            retryable=resp.status_code in (429, 500, 502, 503, 504),
                        )
                    self.circuit_breaker.record_success()
                    async for raw_line in resp.aiter_lines():
                        if cancel_event and cancel_event.is_set():
                            break
                        line = raw_line.strip()
                        if not line or not line.startswith("data:"):
                            continue
                        payload_str = line[5:].strip()
                        if payload_str == "[DONE]":
                            break
                        chunk = json.loads(payload_str)
                        if chunk.get("usage"):
                            reported_in = int(chunk["usage"].get("prompt_tokens") or 0)
                            reported_out = int(chunk["usage"].get("completion_tokens") or 0)
                        choices = chunk.get("choices") or []
                        if choices:
                            delta_obj = choices[0].get("delta") or {}
                            delta = delta_obj.get("content") or ""
                            if choices[0].get("finish_reason"):
                                finish_reason = choices[0]["finish_reason"]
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
                f"{self.provider_name} streaming failed: {exc}",
                provider=self.provider_name,
                retryable=True,
            ) from exc

