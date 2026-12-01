import asyncio
import time
from abc import ABC, abstractmethod
from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from typing import Any

import httpx

from app.core.config import settings
from app.core.logging import get_logger

logger = get_logger(__name__)


class ProviderError(Exception):
    def __init__(
        self,
        message: str,
        provider: str,
        status_code: int | None = None,
        retryable: bool = False,
        not_configured: bool = False,
    ) -> None:
        super().__init__(message)
        self.message = message
        self.provider = provider
        self.status_code = status_code
        self.retryable = retryable
        self.not_configured = not_configured


@dataclass
class ChatMessageInput:
    role: str
    content: str
    images: list[str] = field(default_factory=list)  # base64 or data URLs


@dataclass
class ProviderResponse:
    content: str
    model: str
    provider: str
    input_tokens: int
    output_tokens: int
    total_tokens: int
    latency_ms: float
    finish_reason: str | None = None
    usage_source: str = "provider_reported"  # provider_reported | estimated


@dataclass
class StreamChunk:
    delta: str = ""
    done: bool = False
    input_tokens: int = 0
    output_tokens: int = 0
    total_tokens: int = 0
    finish_reason: str | None = None
    usage_source: str = "estimated"


@dataclass
class ProviderHealth:
    status: str  # connected | unavailable | not_configured
    available_models: list[str] = field(default_factory=list)
    latency_ms: float | None = None
    error: str | None = None


class CircuitBreaker:
    def __init__(self, threshold: int = 3, recovery_seconds: int = 60) -> None:
        self.threshold = threshold
        self.recovery_seconds = recovery_seconds
        self._failures = 0
        self._opened_at: float | None = None

    def is_open(self) -> bool:
        if self._opened_at is None:
            return False
        if time.monotonic() - self._opened_at >= self.recovery_seconds:
            # Allow half-open probe
            return False
        return True

    def record_success(self) -> None:
        self._failures = 0
        self._opened_at = None

    def record_failure(self) -> None:
        self._failures += 1
        if self._failures >= self.threshold:
            self._opened_at = time.monotonic()


def estimate_token_count(text: str) -> int:
    if not text:
        return 0
    return max(1, (len(text) + 3) // 4)


class BaseLLMProvider(ABC):
    provider_name: str

    def __init__(self, base_url: str, timeout: float | None = None) -> None:
        self.base_url = base_url.rstrip("/")
        self.timeout = timeout or settings.PROVIDER_TIMEOUT_SECONDS
        self.circuit_breaker = CircuitBreaker(
            threshold=settings.CIRCUIT_BREAKER_FAILURE_THRESHOLD,
            recovery_seconds=settings.CIRCUIT_BREAKER_RECOVERY_SECONDS,
        )

    def _check_circuit(self) -> None:
        if self.circuit_breaker.is_open():
            raise ProviderError(
                f"Provider '{self.provider_name}' circuit breaker is open after repeated failures.",
                provider=self.provider_name,
                retryable=False,
            )

    async def _with_retry(self, coro_factory):
        self._check_circuit()
        last_exc: Exception | None = None
        max_attempts = settings.PROVIDER_MAX_RETRIES + 1
        for attempt in range(1, max_attempts + 1):
            try:
                result = await coro_factory()
                self.circuit_breaker.record_success()
                return result
            except ProviderError as exc:
                last_exc = exc
                if exc.not_configured:
                    raise
                if not exc.retryable or attempt >= max_attempts:
                    self.circuit_breaker.record_failure()
                    raise
                await asyncio.sleep(0.5 * (2 ** (attempt - 1)))
            except (httpx.ConnectError, httpx.ConnectTimeout, httpx.ReadTimeout) as exc:
                last_exc = exc
                if attempt >= max_attempts:
                    self.circuit_breaker.record_failure()
                    raise ProviderError(
                        f"Network timeout connecting to {self.provider_name}: {exc}",
                        provider=self.provider_name,
                        retryable=True,
                    ) from exc
                await asyncio.sleep(0.5 * (2 ** (attempt - 1)))
        if last_exc:
            raise last_exc

    @abstractmethod
    async def health_check(self) -> ProviderHealth:
        ...

    @abstractmethod
    async def list_models(self) -> list[dict[str, Any]]:
        ...

    @abstractmethod
    async def chat_completion(
        self,
        model: str,
        messages: list[ChatMessageInput],
        temperature: float = 0.7,
        max_tokens: int | None = None,
    ) -> ProviderResponse:
        ...

    @abstractmethod
    async def stream_completion(
        self,
        model: str,
        messages: list[ChatMessageInput],
        temperature: float = 0.7,
        max_tokens: int | None = None,
        cancel_event: asyncio.Event | None = None,
    ) -> AsyncIterator[StreamChunk]:
        ...

