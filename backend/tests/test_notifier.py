"""Notifier sanity tests — make sure unconfigured channels return False without raising."""
from __future__ import annotations

from app.services import notifier_service as nf


class TestNotifierUnconfigured:
    def test_telegram_not_configured(self):
        # conftest forces empty creds; should be False.
        assert nf.telegram_configured() is False

    def test_send_telegram_returns_false_when_unconfigured(self):
        assert nf.send_telegram("hello") is False

    def test_send_desktop_returns_false_when_disabled(self):
        # DESKTOP_NOTIFICATIONS=0 in conftest.
        assert nf.send_desktop("title", "msg") is False

    def test_status_keys(self):
        s = nf.status()
        assert "telegram_configured" in s
        assert "desktop_supported" in s

    def test_send_returns_dict(self):
        out = nf.send("Test", "Body")
        assert out["telegram"] is False
        assert out["desktop"] is False

    def test_osascript_quote_strips_dangerous(self):
        # Verify control chars stripped, quotes escaped (no shell injection vector).
        quoted = nf._osascript_quote('"; do shell script "rm -rf /"; "')
        assert '"' not in quoted or '\\"' in quoted
        assert "\n" not in quoted
        assert len(quoted) <= 250
