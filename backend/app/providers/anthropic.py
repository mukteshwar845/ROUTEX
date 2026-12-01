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


class AnthropicProvider(BaseLLMProvider):
    provider_name = "anthropic"

    def __init__(self, base_url: str | None = None, api_key: str | None = None) -> None:
        super().__init__(base_url or settings.ANTHROPIC_BASE_URL)
        self.api_key = api_key if api_key is not None else settings.ANTHROPIC_API_KEY

    def _headers(self) -> dict[str, str]:
        if not self.api_key:
            raise ProviderError(
                "Anthropic API key not configured.",
                provider=self.provider_name,
                not_configured=True,
            )
        return {
            "x-api-key": self.api_key,
            "anthropic-version": "2023-06-01",
            "content-type": "application/json",
        }

    def _split_system_and_messages(
        self, messages: list[ChatMessageInput]
    ) -> tuple[str | None, list[dict[str, Any]]]:
        system_parts: list[str] = []
        convo: list[dict[str, Any]] = []
        for msg in messages:
            if msg.role == "system":
                system_parts.append(msg.content)
            else:
                if msg.images and msg.role == "user":
                    blocks: list[dict[str, Any]] = [{"type": "text", "text": msg.content}]
                    for img in msg.images:
                        media_type = "image/png"
                        data = img
                        if img.startswith("data:") and ";base64," in img:
                            header, data = img.split(";base64,", 1)
                            media_type = header.replace("data:", "")
                        blocks.append(
                            {
                                "type": "image",
                                "source": {"type": "base64", "media_type": media_type, "data": data},
                            }
                        )
                    convo.append({"role": msg.role, "content": blocks})
                else:
                    convo.append({"role": msg.role, "content": msg.content})
        return ("\n\n".join(system_parts) if system_parts else None), convo

    async def health_check(self) -> ProviderHealth:
        if not self.api_key:
            return ProviderHealth(status="not_configured", error="ANTHROPIC_API_KEY is not set")
        start = time.perf_counter()
        try:
            async with httpx.AsyncClient(timeout=8.0) as client:
                resp = await client.get(f"{self.base_url}/models", headers=self._headers())
                latency = (time.perf_counter() - start) * 1000
                if resp.status_code in (401, 403):
                    return ProviderHealth(
                        status="unavailable", latency_ms=latency, error=f"Auth failed ({resp.status_code})"
                    )
                if resp.status_code != 200:
                    return ProviderHealth(
                        status="unavailable", latency_ms=latency, error=f"HTTP {resp.status_code}"
                    )
                data = resp.json()
                models = [m["id"] for m in data.get("data", []) if "id" in m]
                self.circuit_breaker.record_success()
                return ProviderHealth(status="connected", available_models=models, latency_ms=latency)
        except Exception as exc:
            return ProviderHealth(status="unavailable", error=f"Anthropic unreachable: {exc}")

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
            system_prompt, convo = self._split_system_and_messages(messages)
            payload: dict[str, Any] = {
                "model": model,
                "messages": convo,
                "max_tokens": max_tokens or 2048,
                "temperature": temperature,
            }
            if system_prompt:
                payload["system"] = system_prompt

            async with httpx.AsyncClient(timeout=self.timeout) as client:
                resp = await client.post(
                    f"{self.base_url}/messages", headers=self._headers(), json=payload
                )
                if resp.status_code in (429, 500, 502, 503, 529):
                    raise ProviderError(
                        f"Anthropic transient HTTP {resp.status_code}",
                        provider=self.provider_name,
                        status_code=resp.status_code,
                        retryable=True,
                    )
                if resp.status_code != 200:
                    raise ProviderError(
                        f"Anthropic HTTP {resp.status_code}: {resp.text[:300]}",
                        provider=self.provider_name,
                        status_code=resp.status_code,
                        retryable=False,
                    )
                data = resp.json()
                latency = (time.perf_counter() - start) * 1000
                text_blocks = [b.get("text", "") for b in data.get("content", []) if b.get("type") == "text"]
                content = "".join(text_blocks)
                usage = data.get("usage") or {}
                in_tok = int(usage.get("input_tokens") or 0)
                out_tok = int(usage.get("output_tokens") or 0)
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
                    finish_reason=data.get("stop_reason"),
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
        system_prompt, convo = self._split_system_and_messages(messages)
        payload: dict[str, Any] = {
            "model": model,
            "messages": convo,
            "max_tokens": max_tokens or 2048,
            "temperature": temperature,
            "stream": True,
        }
        if system_prompt:
            payload["system"] = system_prompt

        in_est = sum(estimate_token_count(m.content) for m in messages)
        accumulated = ""
        reported_in = 0
        reported_out = 0
        finish_reason: str | None = None

        try:
            async with httpx.AsyncClient(timeout=self.timeout) as client:
                async with client.stream(
                    "POST", f"{self.base_url}/messages", headers=headers, json=payload
                ) as resp:
                    if resp.status_code != 200:
                        body = await resp.aread()
                        raise ProviderError(
                            f"Anthropic stream HTTP {resp.status_code}: {body.decode('utf-8', 'ignore')[:300]}",
                            provider=self.provider_name,
                            status_code=resp.status_code,
                            retryable=resp.status_code in (429, 500, 502, 503, 529),
                        )
                    self.circuit_breaker.record_success()
                    async for raw_line in resp.aiter_lines():
                        if cancel_event and cancel_event.is_set():
                            break
                        line = raw_line.strip()
                        if not line.startswith("data:"):
                            continue
                        event = json.loads(line[5:].strip())
                        etype = event.get("type")
                        if etype == "message_start":
                            usage = (event.get("message") or {}).get("usage") or {}
                            reported_in = int(usage.get("input_tokens") or 0)
                        elif etype == "content_block_delta":
                            delta = (event.get("delta") or {}).get("text") or ""
                            if delta:
                                accumulated += delta
                                yield StreamChunk(delta=delta, done=False)
                        elif etype == "message_delta":
                            usage = event.get("usage") or {}
                            reported_out = int(usage.get("output_tokens") or reported_out)
                            finish_reason = (event.get("delta") or {}).get("stop_reason")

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
                f"Anthropic streaming failed: {exc}",
                provider=self.provider_name,
                retryable=True,
            ) from exc

