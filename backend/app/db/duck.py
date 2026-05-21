"""DuckDB layer for analytical queries on price + fundamentals history.

DuckDB handles columnar analytics on parquet-backed history elegantly. We use
parameter binding for all queries.
"""
from __future__ import annotations

from contextlib import contextmanager
from typing import Iterator

import duckdb

from app.config import get_settings


SCHEMA = """
CREATE TABLE IF NOT EXISTS price_history (
    symbol VARCHAR NOT NULL,
    date DATE NOT NULL,
    open DOUBLE,
    high DOUBLE,
    low DOUBLE,
    close DOUBLE,
    adj_close DOUBLE,
    volume BIGINT,
    PRIMARY KEY (symbol, date)
);

CREATE TABLE IF NOT EXISTS fundamentals_snapshot (
    symbol VARCHAR NOT NULL,
    snapshot_date DATE NOT NULL,
    sector VARCHAR,
    industry VARCHAR,
    market_cap DOUBLE,
    pe DOUBLE,
    pb DOUBLE,
    ps DOUBLE,
    ev_ebitda DOUBLE,
    roe DOUBLE,
    roce DOUBLE,
    debt_equity DOUBLE,
    current_ratio DOUBLE,
    fcf_yield DOUBLE,
    dividend_yield DOUBLE,
    payout_ratio DOUBLE,
    rev_growth_5y DOUBLE,
    eps_growth_5y DOUBLE,
    PRIMARY KEY (symbol, snapshot_date)
);

CREATE INDEX IF NOT EXISTS idx_fund_sector
    ON fundamentals_snapshot(sector);
"""


@contextmanager
def connection() -> Iterator[duckdb.DuckDBPyConnection]:
    conn = duckdb.connect(str(get_settings().duckdb_full_path))
    try:
        yield conn
    finally:
        conn.close()


def init_db() -> None:
    with connection() as conn:
        conn.execute(SCHEMA)
