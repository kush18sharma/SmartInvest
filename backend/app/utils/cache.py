"""
TTL cache for upstream responses, backed by SQLite so it survives a restart.

Why not a plain dict: the free Alpha Vantage tier allows 25 calls a day and we
cache those responses for 24 hours. With an in-process dict, every restart
threw the day's work away and re-spent the quota on data we already had.

Layout is two tiers. A small bounded dict absorbs hot repeats within a process,
and SQLite holds everything else across restarts. SQLite failures are demoted
to warnings and the cache degrades to memory-only: a cache must never be the
reason the app stops serving.
"""
from __future__ import annotations

import json
import logging
import sqlite3
import time
from contextlib import contextmanager
from pathlib import Path
from threading import Lock
from typing import Any, Callable, Iterator, TypeVar

T = TypeVar("T")

log = logging.getLogger(__name__)

# Cap on the in-memory tier. Entries are cheap (a parsed quote or ratios dict),
# and eviction prefers already-expired keys, so this rarely bites.
_MEMORY_MAX_ENTRIES = 512

_SCHEMA = """
CREATE TABLE IF NOT EXISTS cache_entries (
    key        TEXT PRIMARY KEY,
    value_json TEXT NOT NULL,
    expires_at REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_cache_expires ON cache_entries(expires_at);
"""


class TTLCache:
    """
    Key/value cache with per-entry TTL.

    `get` returns None for both a miss and an expired entry, so a cached None
    is indistinguishable from a miss. That is intentional and matches how
    callers use it: negative results are cached as `{}`, not None.
    """

    def __init__(self, default_ttl: int = 900, path: Path | str | None = None) -> None:
        self._default_ttl = default_ttl
        self._path = Path(path) if path is not None else None
        self._memory: dict[str, tuple[float, Any]] = {}
        self._lock = Lock()
        self._schema_ready = False
        self._disabled = False  # set if SQLite proves unusable

    # ----- storage ------------------------------------------------------------

    def _resolve_path(self) -> Path:
        if self._path is None:
            from app.config import get_settings

            self._path = get_settings().cache_full_path
        return self._path

    @contextmanager
    def _connect(self) -> Iterator[sqlite3.Connection]:
        """
        Fresh connection per operation. FastAPI runs sync endpoints in a
        threadpool and APScheduler adds more threads; sqlite3 connections are
        not shareable across threads, and pooling them would buy little for a
        single-user local app.

        Note `with sqlite3.connect(...)` only commits — it does not close — so
        the close has to happen here or we leak a descriptor per operation.
        """
        conn = sqlite3.connect(self._resolve_path(), timeout=5.0)
        try:
            if not self._schema_ready:
                conn.executescript(_SCHEMA)
                # WAL lets the scheduler read while a request writes.
                conn.execute("PRAGMA journal_mode = WAL")
                self._schema_ready = True
            yield conn
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()

    def _sqlite_get(self, key: str) -> tuple[Any, float] | None:
        if self._disabled:
            return None
        try:
            with self._connect() as conn:
                row = conn.execute(
                    "SELECT value_json, expires_at FROM cache_entries WHERE key = ?",
                    (key,),
                ).fetchone()
                if row is None:
                    return None
                value_json, expires_at = row
                if time.time() > expires_at:
                    conn.execute("DELETE FROM cache_entries WHERE key = ?", (key,))
                    return None
                return json.loads(value_json), expires_at
        except (sqlite3.Error, json.JSONDecodeError) as exc:
            self._degrade(exc)
            return None

    def _sqlite_set(self, key: str, value_json: str, expires_at: float) -> None:
        if self._disabled:
            return
        try:
            with self._connect() as conn:
                conn.execute(
                    "INSERT INTO cache_entries (key, value_json, expires_at) "
                    "VALUES (?, ?, ?) "
                    "ON CONFLICT(key) DO UPDATE SET "
                    "value_json = excluded.value_json, expires_at = excluded.expires_at",
                    (key, value_json, expires_at),
                )
        except sqlite3.Error as exc:
            self._degrade(exc)

    def _degrade(self, exc: Exception) -> None:
        """Fall back to memory-only rather than failing the caller's request."""
        if not self._disabled:
            self._disabled = True
            log.warning("Cache persistence disabled after SQLite error: %s", exc)

    # ----- memory tier --------------------------------------------------------

    def _memory_put(self, key: str, value: Any, expires_at: float) -> None:
        with self._lock:
            if len(self._memory) >= _MEMORY_MAX_ENTRIES and key not in self._memory:
                self._evict_locked()
            self._memory[key] = (expires_at, value)

    def _evict_locked(self) -> None:
        """Drop expired entries; if none are expired, drop the soonest to expire."""
        now = time.time()
        expired = [k for k, (exp, _) in self._memory.items() if now > exp]
        if expired:
            for k in expired:
                self._memory.pop(k, None)
            return
        soonest = min(self._memory.items(), key=lambda kv: kv[1][0])[0]
        self._memory.pop(soonest, None)

    # ----- public API ---------------------------------------------------------

    def get(self, key: str) -> Any | None:
        with self._lock:
            entry = self._memory.get(key)
        if entry is not None:
            expires_at, value = entry
            if time.time() <= expires_at:
                return value
            with self._lock:
                self._memory.pop(key, None)

        hit = self._sqlite_get(key)
        if hit is None:
            return None
        value, expires_at = hit
        # Promote so the next read in this process skips the disk round-trip.
        self._memory_put(key, value, expires_at)
        return value

    def set(self, key: str, value: Any, ttl: float | None = None) -> None:
        ttl = ttl if ttl is not None else self._default_ttl
        expires_at = time.time() + ttl
        self._memory_put(key, value, expires_at)

        try:
            value_json = json.dumps(value)
        except (TypeError, ValueError) as exc:
            # Loud, but not fatal. get_info() passes through yfinance's raw info
            # dict, whose shape we do not control and which changes between
            # library versions; raising here would turn a serialisation quirk
            # into a failed user request. The entry stays in the memory tier and
            # simply does not survive a restart.
            log.error(
                "Cache value for %r is not JSON-serialisable (%s: %s) — "
                "holding in memory only, it will not survive a restart",
                key,
                type(value).__name__,
                exc,
            )
            return

        self._sqlite_set(key, value_json, expires_at)

    def get_or_set(
        self, key: str, producer: Callable[[], T], ttl: float | None = None
    ) -> T:
        cached = self.get(key)
        if cached is not None:
            return cached  # type: ignore[return-value]
        # Producer runs unlocked: it is usually a network call, and holding the
        # lock across it would serialise every unrelated cache read.
        value = producer()
        self.set(key, value, ttl=ttl)
        return value

    def invalidate(self, key: str) -> None:
        with self._lock:
            self._memory.pop(key, None)
        if self._disabled:
            return
        try:
            with self._connect() as conn:
                conn.execute("DELETE FROM cache_entries WHERE key = ?", (key,))
        except sqlite3.Error as exc:
            self._degrade(exc)

    def sweep_expired(self) -> int:
        """Delete expired rows. Called at startup; returns the number removed."""
        with self._lock:
            now = time.time()
            for k in [k for k, (exp, _) in self._memory.items() if now > exp]:
                self._memory.pop(k, None)
        if self._disabled:
            return 0
        try:
            with self._connect() as conn:
                cur = conn.execute(
                    "DELETE FROM cache_entries WHERE expires_at < ?", (time.time(),)
                )
                return cur.rowcount or 0
        except sqlite3.Error as exc:
            self._degrade(exc)
            return 0


_global_cache: TTLCache | None = None


def get_cache() -> TTLCache:
    global _global_cache
    if _global_cache is None:
        from app.config import get_settings

        _global_cache = TTLCache(default_ttl=get_settings().quote_cache_ttl)
    return _global_cache
