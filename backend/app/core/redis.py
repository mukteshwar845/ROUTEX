import json
import time
from typing import Any

from redis.asyncio import Redis

from app.core.config import settings
from app.core.logging import get_logger

logger = get_logger(__name__)


class CacheAndRateLimitClient:
    """Uses Redis when available; falls back to bounded in-memory state when Redis is not running."""

    def __init__(self) -> None:
        self._redis: Redis | None = None
        self._redis_connected: bool = False
        self._memory_kv: dict[str, tuple[str, float | None]] = {}
        self._memory_rate: dict[str, list[float]] = {}

    async def connect(self) -> None:
        if not settings.REDIS_URL:
            self._redis_connected = False
            return
        try:
            client = Redis.from_url(
                settings.REDIS_URL,
                encoding="utf-8",
                decode_responses=True,
                socket_connect_timeout=1.5,
                socket_timeout=1.5,
            )
            await client.ping()
            self._redis = client
            self._redis_connected = True
            logger.info("redis_connected", url=settings.REDIS_URL.split("@")[-1])
        except Exception as exc:
            self._redis = None
            self._redis_connected = False
            logger.warning("redis_unavailable_using_memory_fallback", error=str(exc))

    async def disconnect(self) -> None:
        if self._redis is not None:
            await self._redis.aclose()
            self._redis = None
            self._redis_connected = False

    @property
    def is_redis_connected(self) -> bool:
        return self._redis_connected

    async def health(self) -> dict[str, Any]:
        if self._redis is not None:
            try:
                await self._redis.ping()
                self._redis_connected = True
                return {"status": "connected", "backend": "redis"}
            except Exception as exc:
                self._redis_connected = False
                return {"status": "degraded", "backend": "memory_fallback", "error": str(exc)}
        return {"status": "degraded", "backend": "memory_fallback", "detail": "Redis not reachable"}

    async def get_json(self, key: str) -> Any | None:
        if self._redis is not None and self._redis_connected:
            try:
                val = await self._redis.get(key)
                return json.loads(val) if val else None
            except Exception:
                pass
        item = self._memory_kv.get(key)
        if not item:
            return None
        raw, expires_at = item
        if expires_at is not None and time.time() > expires_at:
            self._memory_kv.pop(key, None)
            return None
        return json.loads(raw)

    async def set_json(self, key: str, value: Any, ttl_seconds: int = 300) -> None:
        raw = json.dumps(value, default=str)
        if self._redis is not None and self._redis_connected:
            try:
                await self._redis.setex(key, ttl_seconds, raw)
                return
            except Exception:
                pass
        expires_at = time.time() + ttl_seconds if ttl_seconds > 0 else None
        self._memory_kv[key] = (raw, expires_at)

    async def delete(self, key: str) -> None:
        if self._redis is not None and self._redis_connected:
            try:
                await self._redis.delete(key)
            except Exception:
                pass
        self._memory_kv.pop(key, None)

    async def check_rate_limit(self, bucket: str, limit: int, window_seconds: int = 60) -> tuple[bool, int]:
        now = time.time()
        if self._redis is not None and self._redis_connected:
            try:
                key = f"rl:{bucket}"
                pipe = self._redis.pipeline()
                pipe.zremrangebyscore(key, 0, now - window_seconds)
                pipe.zadd(key, {f"{now}": now})
                pipe.zcard(key)
                pipe.expire(key, window_seconds + 5)
                _, _, count, _ = await pipe.execute()
                remaining = max(0, limit - int(count))
                return int(count) <= limit, remaining
            except Exception:
                pass

        entries = [ts for ts in self._memory_rate.get(bucket, []) if ts > now - window_seconds]
        entries.append(now)
        self._memory_rate[bucket] = entries
        remaining = max(0, limit - len(entries))
        return len(entries) <= limit, remaining


cache_client = CacheAndRateLimitClient()

