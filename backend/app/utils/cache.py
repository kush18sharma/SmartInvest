"""Tiny in-memory TTL cache. Adequate for a single-user local terminal."""
from __future__ import annotations

import time
from threading import Lock
from typing import Any, Callable, TypeVar

T = TypeVar("T")


class TTLCache:
    def __init__(self, default_ttl: int = 900) -> None:
        self._store: dict[str, tuple[float, Any]] = {}
        self._lock = Lock()
        self._default_ttl = default_ttl

    def get(self, key: str) -> Any | None:
        with self._lock:
            entry = self._store.get(key)
            if not entry:
                return None
            expires_at, value = entry
            if time.time() > expires_at:
                self._store.pop(key, None)
                return None
            return value

    def set(self, key: str, value: Any, ttl: int | None = None) -> None:
        ttl = ttl if ttl is not None else self._default_ttl
        with self._lock:
            self._store[key] = (time.time() + ttl, value)

    def get_or_set(
        self, key: str, producer: Callable[[], T], ttl: int | None = None
    ) -> T:
        cached = self.get(key)
        if cached is not None:
            return cached  # type: ignore[return-value]
        value = producer()
        self.set(key, value, ttl=ttl)
        return value

    def invalidate(self, key: str) -> None:
        with self._lock:
            self._store.pop(key, None)


_global_cache: TTLCache | None = None


def get_cache() -> TTLCache:
    global _global_cache
    if _global_cache is None:
        from app.config import get_settings

        _global_cache = TTLCache(default_ttl=get_settings().quote_cache_ttl)
    return _global_cache
