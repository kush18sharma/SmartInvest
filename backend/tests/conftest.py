"""Pytest config: isolate test databases to a temp dir so we don't trample the real one."""
from __future__ import annotations

import os
import sys
import tempfile
from pathlib import Path

# Ensure the backend package is importable when running pytest from any cwd.
BACKEND_ROOT = Path(__file__).resolve().parents[1]
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

# Force isolated, per-run DB locations BEFORE app modules load.
_TMP = Path(tempfile.mkdtemp(prefix="terminal-tests-"))
os.environ.setdefault("SQLITE_PATH", str(_TMP / "test.db"))
os.environ.setdefault("DUCKDB_PATH", str(_TMP / "test.duckdb"))
os.environ.setdefault("CACHE_PATH", str(_TMP / "test-cache.db"))
# Don't fire real network in tests by default.
os.environ.setdefault("ALPHAVANTAGE_API_KEY", "")
os.environ.setdefault("TELEGRAM_BOT_TOKEN", "")
os.environ.setdefault("TELEGRAM_CHAT_ID", "")
os.environ.setdefault("DESKTOP_NOTIFICATIONS", "0")
