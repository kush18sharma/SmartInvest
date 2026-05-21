"""Research journal: per-ticker timestamped notes.

Stored in SQLite (table: notes). All queries parameter-bound. Body length
capped to prevent unbounded storage.
"""
from __future__ import annotations

from datetime import datetime
from typing import Any

from app.db import sqlite as sql
from app.db.notes_schema import ensure_notes_table
from app.utils.symbols import normalize

MAX_BODY = 20_000
MAX_TAGS = 500


def _now() -> str:
    return datetime.utcnow().isoformat(timespec="seconds")


def add_note(symbol: str, body: str, tags: str = "") -> int:
    ensure_notes_table()
    sym = normalize(symbol)
    body = (body or "").strip()
    if not body:
        raise ValueError("body required")
    if len(body) > MAX_BODY:
        raise ValueError(f"body too long (max {MAX_BODY})")
    tags = (tags or "")[:MAX_TAGS]
    now = _now()
    with sql.connection() as conn:
        c = conn.execute(
            "INSERT INTO notes (symbol, body, tags, created_at, updated_at) "
            "VALUES (?, ?, ?, ?, ?)",
            (sym, body, tags, now, now),
        )
        return int(c.lastrowid or 0)


def list_notes(symbol: str | None = None) -> list[dict[str, Any]]:
    ensure_notes_table()
    if symbol:
        sym = normalize(symbol)
        with sql.connection() as conn:
            rows = conn.execute(
                "SELECT id, symbol, body, tags, created_at, updated_at "
                "FROM notes WHERE symbol = ? ORDER BY created_at DESC",
                (sym,),
            ).fetchall()
    else:
        with sql.connection() as conn:
            rows = conn.execute(
                "SELECT id, symbol, body, tags, created_at, updated_at "
                "FROM notes ORDER BY created_at DESC LIMIT 500"
            ).fetchall()
    return [dict(r) for r in rows]


def update_note(note_id: int, body: str, tags: str = "") -> bool:
    ensure_notes_table()
    body = (body or "").strip()
    if not body:
        raise ValueError("body required")
    if len(body) > MAX_BODY:
        raise ValueError(f"body too long (max {MAX_BODY})")
    tags = (tags or "")[:MAX_TAGS]
    with sql.connection() as conn:
        c = conn.execute(
            "UPDATE notes SET body = ?, tags = ?, updated_at = ? WHERE id = ?",
            (body, tags, _now(), note_id),
        )
        return c.rowcount > 0


def delete_note(note_id: int) -> bool:
    ensure_notes_table()
    with sql.connection() as conn:
        c = conn.execute("DELETE FROM notes WHERE id = ?", (note_id,))
        return c.rowcount > 0
