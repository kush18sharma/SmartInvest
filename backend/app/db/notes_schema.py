"""Schema migration for the notes table. Imported by main on startup."""
from __future__ import annotations

from app.db import sqlite as sql

NOTES_SCHEMA = """
CREATE TABLE IF NOT EXISTS notes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    symbol TEXT NOT NULL,
    body TEXT NOT NULL,
    tags TEXT DEFAULT '',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_notes_symbol ON notes(symbol);
CREATE INDEX IF NOT EXISTS idx_notes_created ON notes(created_at DESC);
"""


def ensure_notes_table() -> None:
    with sql.connection() as conn:
        conn.executescript(NOTES_SCHEMA)
