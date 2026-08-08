"""Schema for the editable symbol lists behind the Home and Markets screens.

One row per symbol in a block, where a block is one board on screen ("forex",
"commodities", …). Kept as rows rather than a JSON blob so the UI can add and
remove a single symbol without read-modify-write races between panels.
"""
from __future__ import annotations

from app.db import sqlite as sql

MARKETS_SCHEMA = """
CREATE TABLE IF NOT EXISTS market_block_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    block       TEXT NOT NULL,
    symbol      TEXT NOT NULL,
    label       TEXT DEFAULT '',
    sort_order  INTEGER DEFAULT 0,
    created_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(block, symbol)
);
CREATE INDEX IF NOT EXISTS idx_mbi_block ON market_block_items(block, sort_order);

-- Which blocks have had their starting contents put in, for the ones whose
-- start is a copy of something else rather than a fixed list. An empty block
-- is otherwise indistinguishable from one emptied on purpose, and that
-- difference decides whether a symbol you deleted reappears on restart.
CREATE TABLE IF NOT EXISTS market_block_seeds (
    block      TEXT PRIMARY KEY,
    seeded_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
"""


def ensure_markets_tables() -> None:
    # The board machinery also serves the `watchlist` block, which reads the
    # core `watchlist` table rather than keeping a second copy of the same
    # list here, so the base schema has to exist too.
    sql.init_db()
    with sql.connection() as conn:
        conn.executescript(MARKETS_SCHEMA)
