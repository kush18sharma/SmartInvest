"""Schema for the paper broker: virtual cash, the order book, and fills.

Positions are deliberately absent. They are replayed from `paper_fills` on
every read, keyed by (symbol, product), so there is no second copy of the
truth to drift out of sync with the fills that produced it.

Timestamps are stored as ISO-8601 UTC strings in TEXT columns rather than
TIMESTAMP. The connection opens with `detect_types=PARSE_DECLTYPES`, which
would hand back naive datetimes for a TIMESTAMP column, and the fill engine
compares order times against Unix-second bar stamps — an offset-aware string
that round-trips through `datetime.fromisoformat` avoids that ambiguity.
"""
from __future__ import annotations

from app.db import sqlite as sql

PAPER_SCHEMA = """
CREATE TABLE IF NOT EXISTS paper_funds (
    currency      TEXT PRIMARY KEY,
    starting_cash REAL NOT NULL,
    cash          REAL NOT NULL,
    updated_at    TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS paper_orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    symbol         TEXT NOT NULL,
    side           TEXT NOT NULL CHECK (side IN ('BUY', 'SELL')),
    product        TEXT NOT NULL CHECK (product IN ('MIS', 'CNC')),
    order_type     TEXT NOT NULL CHECK (order_type IN ('MKT', 'LMT', 'SL', 'SLM')),
    quantity       REAL NOT NULL CHECK (quantity > 0),
    limit_price    REAL,
    trigger_price  REAL,
    status         TEXT NOT NULL
                   CHECK (status IN ('OPEN', 'FILLED', 'CANCELLED', 'REJECTED')),
    filled_qty     REAL NOT NULL DEFAULT 0,
    avg_fill_price REAL,
    currency       TEXT NOT NULL DEFAULT 'USD',
    reject_reason  TEXT NOT NULL DEFAULT '',
    placed_at      TEXT NOT NULL,
    updated_at     TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_paper_orders_status ON paper_orders(status, id);

CREATE TABLE IF NOT EXISTS paper_fills (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id   INTEGER NOT NULL REFERENCES paper_orders(id) ON DELETE CASCADE,
    symbol     TEXT NOT NULL,
    side       TEXT NOT NULL CHECK (side IN ('BUY', 'SELL')),
    product    TEXT NOT NULL CHECK (product IN ('MIS', 'CNC')),
    quantity   REAL NOT NULL,
    price      REAL NOT NULL,
    fees       REAL NOT NULL DEFAULT 0,
    currency   TEXT NOT NULL DEFAULT 'USD',
    tx_id      INTEGER,
    fill_basis TEXT NOT NULL DEFAULT 'LAST',
    filled_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_paper_fills_symbol ON paper_fills(symbol, id);
"""


def ensure_paper_tables() -> None:
    sql.init_db()
    with sql.connection() as conn:
        conn.executescript(PAPER_SCHEMA)
    ensure_transaction_source()


def ensure_transaction_source() -> None:
    """Add `transactions.source` to databases created before paper trading.

    Paper fills are mirrored into the portfolio ledger, so a row needs to say
    where it came from. `sqlite.SCHEMA` only runs CREATE TABLE IF NOT EXISTS,
    which is a no-op on an existing table, hence the explicit ALTER.
    """
    with sql.connection() as conn:
        cols = {
            row["name"]
            for row in conn.execute("PRAGMA table_info(transactions)").fetchall()
        }
        if "source" not in cols:
            conn.execute(
                "ALTER TABLE transactions "
                "ADD COLUMN source TEXT NOT NULL DEFAULT 'REAL'"
            )
