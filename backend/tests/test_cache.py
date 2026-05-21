"""TTL cache behavior."""
from __future__ import annotations

import time

from app.utils.cache import TTLCache


class TestTTLCache:
    def test_set_get_basic(self):
        c = TTLCache(default_ttl=60)
        c.set("k", "v")
        assert c.get("k") == "v"

    def test_get_or_set_calls_factory_once(self):
        c = TTLCache(default_ttl=60)
        calls = {"n": 0}

        def factory():
            calls["n"] += 1
            return "computed"

        v1 = c.get_or_set("k", factory)
        v2 = c.get_or_set("k", factory)
        assert v1 == "computed"
        assert v2 == "computed"
        assert calls["n"] == 1

    def test_expiry_drops_value(self):
        c = TTLCache(default_ttl=60)
        c.set("k", "v", ttl=0.05)
        time.sleep(0.1)
        assert c.get("k") is None

    def test_miss_returns_none(self):
        c = TTLCache(default_ttl=60)
        assert c.get("missing") is None
