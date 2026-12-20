"""Small configurable in-process sliding-window rate limiter.

This is deliberately dependency-free and appropriate for a single-process
hackathon/development deployment. For multiple workers or replicas, replace the
store with Redis (the middleware contract can stay the same).
"""
import math
import threading
import time
from collections import deque

from fastapi import Request
from fastapi.responses import JSONResponse

from app.core.config import settings


class SlidingWindowRateLimiter:
    def __init__(self) -> None:
        self._hits: dict[str, deque[float]] = {}
        self._lock = threading.Lock()
        self._redis = None
        if settings.REDIS_URL:
            try:
                import redis

                self._redis = redis.Redis.from_url(settings.REDIS_URL, decode_responses=True, socket_timeout=1.0)
            except Exception:
                self._redis = None

    def check(self, key: str, limit: int, window_seconds: int = 60) -> tuple[bool, int, int]:
        if self._redis is not None:
            try:
                now_ms = int(time.time() * 1000)
                cutoff_ms = now_ms - window_seconds * 1000
                rkey = f"rl:{key}"
                pipe = self._redis.pipeline()
                pipe.zremrangebyscore(rkey, 0, cutoff_ms)
                pipe.zcard(rkey)
                pipe.zadd(rkey, {f"{now_ms}-{time.monotonic_ns()}": now_ms})
                pipe.expire(rkey, window_seconds)
                _, count, _, _ = pipe.execute()
                if count >= max(1, limit):
                    return False, max(1, window_seconds), 0
                return True, 0, max(0, limit - count - 1)
            except Exception:
                pass

        now = time.monotonic()
        cutoff = now - window_seconds
        with self._lock:
            hits = self._hits.setdefault(key, deque())
            while hits and hits[0] <= cutoff:
                hits.popleft()
            if len(hits) >= max(1, limit):
                retry_after = max(1, math.ceil(hits[0] + window_seconds - now))
                return False, retry_after, 0
            hits.append(now)
            remaining = max(0, limit - len(hits))
            if len(self._hits) > 10000:
                stale = [k for k, values in self._hits.items() if not values or values[-1] <= cutoff]
                for stale_key in stale[:2000]:
                    self._hits.pop(stale_key, None)
            return True, 0, remaining

    def reset(self) -> None:
        with self._lock:
            self._hits.clear()


limiter = SlidingWindowRateLimiter()


def reset_rate_limits() -> None:
    """Test hook; also useful when rotating an in-process development server."""
    limiter.reset()


def auth_rate_limit_path(path: str) -> bool:
    return path in {
        f"{settings.API_PREFIX}/auth/login",
        f"{settings.API_PREFIX}/auth/register",
        f"{settings.API_PREFIX}/auth/forgot-password",
        f"{settings.API_PREFIX}/auth/reset-password",
        f"{settings.API_PREFIX}/auth/phone/send-otp",
        f"{settings.API_PREFIX}/auth/phone/verify-otp",
        f"{settings.API_PREFIX}/auth/firebase-phone",
        f"{settings.API_PREFIX}/auth/firebase-email",
        f"{settings.API_PREFIX}/auth/google",
        f"{settings.API_PREFIX}/auth/cognito/exchange",
    }


async def rate_limit_middleware(request: Request, call_next):
    if not settings.RATE_LIMIT_ENABLED:
        return await call_next(request)
    path = request.url.path
    if request.method == "OPTIONS" or not path.startswith(f"{settings.API_PREFIX}/"):
        return await call_next(request)
    # Health checks are used by Docker/load balancers and must not be throttled.
    if path == f"{settings.API_PREFIX}/health":
        return await call_next(request)

    # Use the direct peer, not a spoofable X-Forwarded-For value. A trusted
    # reverse proxy can be supported later with an explicit proxy allow-list.
    peer = request.client.host if request.client else "unknown"
    if request.method == "POST" and auth_rate_limit_path(path):
        key = f"auth:{peer}:{path}"
        limit = settings.AUTH_RATE_LIMIT_PER_MINUTE
    else:
        # Per-route throttling protects write/API abuse without blocking normal
        # interactive browsing across many different endpoints.
        key = f"api:{peer}:{request.method}:{path}"
        limit = settings.RATE_LIMIT_PER_MINUTE
    allowed, retry_after, remaining = limiter.check(key, limit)
    if not allowed:
        return JSONResponse(
            status_code=429,
            content={"detail": f"Too many requests. Please try again in {retry_after} seconds."},
            headers={"Retry-After": str(retry_after), "X-RateLimit-Limit": str(limit), "X-RateLimit-Remaining": "0"},
        )
    response = await call_next(request)
    response.headers.setdefault("X-RateLimit-Limit", str(limit))
    response.headers.setdefault("X-RateLimit-Remaining", str(remaining))
    return response
