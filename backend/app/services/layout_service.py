"""Persistence for the dock layout the user has arranged.

The layout is dockview's own serialised form. We deliberately do not model it:
its shape is dockview's business and it changes between their releases. What we
do enforce is that it is a JSON object and that it is not large enough to be
a storage problem, and the frontend re-validates on load because a layout
written by an older build can reference a panel id that no longer exists.
"""
from __future__ import annotations

import json
from datetime import datetime
from typing import Any

from app.db import sqlite as sql
from app.db.layout_schema import ensure_layout_table

# Room for a very elaborate arrangement; a typical one is a few KB.
MAX_LAYOUT_BYTES = 256 * 1024
# Only one arrangement for now. Named so multiple workspaces are a row, not a
# schema change.
DEFAULT_NAME = "default"


def get_layout(name: str = DEFAULT_NAME) -> dict[str, Any] | None:
    ensure_layout_table()
    with sql.connection() as conn:
        row = conn.execute(
            "SELECT layout_json FROM layouts WHERE name = ?", (name,)
        ).fetchone()
    if not row:
        return None
    try:
        return json.loads(row["layout_json"])
    except json.JSONDecodeError:
        # Corrupt row: report it as absent so the caller falls back to the
        # default arrangement rather than failing the request.
        return None


def save_layout(layout: dict[str, Any], name: str = DEFAULT_NAME) -> None:
    if not isinstance(layout, dict):
        raise ValueError("layout must be a JSON object")
    encoded = json.dumps(layout, separators=(",", ":"))
    if len(encoded.encode("utf-8")) > MAX_LAYOUT_BYTES:
        raise ValueError(f"layout too large (max {MAX_LAYOUT_BYTES} bytes)")

    ensure_layout_table()
    with sql.connection() as conn:
        conn.execute(
            "INSERT INTO layouts (name, layout_json, updated_at) VALUES (?, ?, ?) "
            "ON CONFLICT(name) DO UPDATE SET layout_json = excluded.layout_json, "
            "updated_at = excluded.updated_at",
            (name, encoded, datetime.utcnow().isoformat(timespec="seconds")),
        )


def reset_layout(name: str = DEFAULT_NAME) -> bool:
    ensure_layout_table()
    with sql.connection() as conn:
        c = conn.execute("DELETE FROM layouts WHERE name = ?", (name,))
        return c.rowcount > 0
