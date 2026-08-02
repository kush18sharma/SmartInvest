"""TTL cache behaviour, including persistence across instances."""
from __future__ import annotations

import sqlite3
import time

import pytest

from app.utils.cache import TTLCache


@pytest.fixture
def cache_path(tmp_path):
    return tmp_path / "cache.db"


class TestTTLCache:
    def test_set_get_basic(self, cache_path):
        c = TTLCache(default_ttl=60, path=cache_path)
        c.set("k", "v")
        assert c.get("k") == "v"

    def test_get_or_set_calls_factory_once(self, cache_path):
        c = TTLCache(default_ttl=60, path=cache_path)
        calls = {"n": 0}

        def factory():
            calls["n"] += 1
            return "computed"

        v1 = c.get_or_set("k", factory)
        v2 = c.get_or_set("k", factory)
        assert v1 == "computed"
        assert v2 == "computed"
        assert calls["n"] == 1

    def test_expiry_drops_value(self, cache_path):
        c = TTLCache(default_ttl=60, path=cache_path)
        c.set("k", "v", ttl=0.05)
        time.sleep(0.1)
        assert c.get("k") is None

    def test_miss_returns_none(self, cache_path):
        c = TTLCache(default_ttl=60, path=cache_path)
        assert c.get("missing") is None

    def test_invalidate_removes_value(self, cache_path):
        c = TTLCache(default_ttl=60, path=cache_path)
        c.set("k", "v")
        c.invalidate("k")
        assert c.get("k") is None

    def test_set_overwrites_existing_key(self, cache_path):
        c = TTLCache(default_ttl=60, path=cache_path)
        c.set("k", "first")
        c.set("k", "second")
        assert c.get("k") == "second"
        # And the overwrite must reach disk, not just the memory tier.
        assert TTLCache(default_ttl=60, path=cache_path).get("k") == "second"


class TestPersistence:
    """The reason this cache exists: surviving a process restart."""

    def test_value_survives_a_new_instance(self, cache_path):
        TTLCache(default_ttl=60, path=cache_path).set("quote:AAPL", {"last": 190.5})
        fresh = TTLCache(default_ttl=60, path=cache_path)
        assert fresh.get("quote:AAPL") == {"last": 190.5}

    def test_expired_value_does_not_survive(self, cache_path):
        TTLCache(default_ttl=60, path=cache_path).set("k", "v", ttl=0.05)
        time.sleep(0.1)
        assert TTLCache(default_ttl=60, path=cache_path).get("k") is None

    def test_get_or_set_skips_producer_after_restart(self, cache_path):
        """A restart must not re-spend the upstream API quota."""
        TTLCache(default_ttl=60, path=cache_path).get_or_set("k", lambda: "expensive")

        fresh = TTLCache(default_ttl=60, path=cache_path)
        calls = {"n": 0}

        def producer():
            calls["n"] += 1
            return "expensive"

        assert fresh.get_or_set("k", producer) == "expensive"
        assert calls["n"] == 0

    def test_invalidate_persists(self, cache_path):
        c = TTLCache(default_ttl=60, path=cache_path)
        c.set("k", "v")
        c.invalidate("k")
        assert TTLCache(default_ttl=60, path=cache_path).get("k") is None

    def test_round_trips_nested_structures(self, cache_path):
        payload = {
            "bars": [{"t": "2024-01-01", "close": 1.5}, {"t": "2024-01-02", "close": None}],
            "meta": {"currency": "USD", "count": 2},
        }
        TTLCache(default_ttl=60, path=cache_path).set("history:AAPL", payload)
        assert TTLCache(default_ttl=60, path=cache_path).get("history:AAPL") == payload

    def test_empty_dict_is_a_hit_not_a_miss(self, cache_path):
        """Negative results are cached as {} and must not re-trigger a fetch."""
        c = TTLCache(default_ttl=60, path=cache_path)
        c.set("k", {})
        assert c.get("k") == {}
        assert TTLCache(default_ttl=60, path=cache_path).get("k") == {}


class TestSweep:
    def test_sweep_removes_only_expired_rows(self, cache_path):
        c = TTLCache(default_ttl=60, path=cache_path)
        c.set("stale", "x", ttl=0.05)
        c.set("fresh", "y", ttl=60)
        time.sleep(0.1)

        assert c.sweep_expired() == 1

        fresh = TTLCache(default_ttl=60, path=cache_path)
        assert fresh.get("stale") is None
        assert fresh.get("fresh") == "y"

    def test_sweep_on_empty_cache_is_zero(self, cache_path):
        assert TTLCache(default_ttl=60, path=cache_path).sweep_expired() == 0


class TestDegradation:
    """A cache must never be the reason a request fails."""

    def test_unserialisable_value_is_served_but_not_persisted(self, cache_path, caplog):
        c = TTLCache(default_ttl=60, path=cache_path)
        c.set("k", {"fn": object()})

        assert c.get("k") is not None  # still served from the memory tier
        assert TTLCache(default_ttl=60, path=cache_path).get("k") is None
        assert any("not JSON-serialisable" in r.message for r in caplog.records)

    def test_unwritable_path_degrades_to_memory_only(self, tmp_path, caplog):
        # A directory where the DB file should be makes every SQLite op fail.
        bad = tmp_path / "cache.db"
        bad.mkdir()

        c = TTLCache(default_ttl=60, path=bad)
        c.set("k", "v")
        assert c.get("k") == "v"
        assert any("persistence disabled" in r.message for r in caplog.records)

    def test_corrupt_database_degrades_rather_than_raising(self, cache_path):
        cache_path.write_bytes(b"this is not a sqlite database")
        c = TTLCache(default_ttl=60, path=cache_path)
        c.set("k", "v")
        assert c.get("k") == "v"


class TestMemoryTier:
    def test_memory_tier_is_bounded(self, cache_path):
        from app.utils.cache import _MEMORY_MAX_ENTRIES

        c = TTLCache(default_ttl=60, path=cache_path)
        for i in range(_MEMORY_MAX_ENTRIES + 50):
            c.set(f"k{i}", i)

        assert len(c._memory) <= _MEMORY_MAX_ENTRIES
        # Evicted keys are still readable — they were only dropped from memory.
        assert c.get("k0") == 0

    def test_memory_hit_does_not_touch_disk(self, cache_path):
        c = TTLCache(default_ttl=60, path=cache_path)
        c.set("k", "v")

        # Deleting the row behind the cache's back proves the read was served
        # from memory rather than SQLite.
        with sqlite3.connect(cache_path) as conn:
            conn.execute("DELETE FROM cache_entries")

        assert c.get("k") == "v"
