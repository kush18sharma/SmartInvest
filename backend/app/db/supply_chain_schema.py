"""Schema migration for the supply_chain_links table.

Stores public-company supply relationships in one direction:
each row is "customer BUYS product FROM supplier". Both customer and supplier
are tickers (uppercase, exchange-suffixed where applicable).

Suppliers-of(X) = rows where customer = X.
Customers-of(X) = rows where supplier = X.
"""
from __future__ import annotations

from app.db import sqlite as sql

SUPPLY_CHAIN_SCHEMA = """
CREATE TABLE IF NOT EXISTS supply_chain_links (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    customer    TEXT NOT NULL,
    supplier    TEXT NOT NULL,
    product     TEXT NOT NULL,
    source_url  TEXT DEFAULT '',
    notes       TEXT DEFAULT '',
    created_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(customer, supplier, product)
);
CREATE INDEX IF NOT EXISTS idx_sc_customer ON supply_chain_links(customer);
CREATE INDEX IF NOT EXISTS idx_sc_supplier ON supply_chain_links(supplier);
"""


def ensure_supply_chain_table() -> None:
    with sql.connection() as conn:
        conn.executescript(SUPPLY_CHAIN_SCHEMA)
