"""Schema migration for the saved dock layout. Imported by main on startup."""
from __future__ import annotations

from app.db import sqlite as sql

LAYOUT_SCHEMA = """
CREATE TABLE IF NOT EXISTS layouts (
    name TEXT PRIMARY KEY,
    layout_json TEXT NOT NULL,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
"""


def ensure_layout_table() -> None:
    with sql.connection() as conn:
        conn.executescript(LAYOUT_SCHEMA)
