"""Universe loader + screener using DuckDB.

Universe ingestion pulls fundamentals for a curated list of US + India tickers
nightly into the fundamentals_snapshot table; the screener then runs filtered
queries via parameter binding.

CSV-driven universes:
- Drop files into `terminal/data/universes/*.csv` with header `symbol,name`.
- They are auto-discovered and merged with the built-in starter universes.
"""
from __future__ import annotations

import csv
import json
import logging
import re
from datetime import date
from pathlib import Path
from typing import Any

from app.config import REPO_ROOT
from app.db import duck, sqlite as sql
from app.services import yfinance_service as yfs
from app.utils.symbols import normalize

log = logging.getLogger(__name__)

UNIVERSE_DIR = REPO_ROOT / "data" / "universes"


def _load_csv_universes() -> dict[str, list[str]]:
    """Discover CSV files in the universes dir and load symbols.

    Filenames become universe names (uppercase, no extension).
    Each row's symbol is validated against the ticker allow-list.
    """
    out: dict[str, list[str]] = {}
    if not UNIVERSE_DIR.exists():
        return out
    for path in UNIVERSE_DIR.glob("*.csv"):
        name = path.stem.upper().replace(" ", "_")
        if not re.fullmatch(r"[A-Z0-9_]+", name):
            log.warning("Skipping CSV with non-alphanumeric name: %s", path.name)
            continue
        symbols: list[str] = []
        try:
            with path.open("r", encoding="utf-8") as f:
                reader = csv.DictReader(f)
                for row in reader:
                    sym = (row.get("symbol") or "").strip().upper()
                    if not sym:
                        continue
                    try:
                        symbols.append(normalize(sym))
                    except ValueError:
                        log.warning("Skipping invalid ticker '%s' in %s", sym, path.name)
        except Exception as e:
            log.warning("Failed to load CSV universe %s: %s", path.name, e)
            continue
        if symbols:
            out[name] = symbols
            log.info("Loaded CSV universe %s with %d symbols", name, len(symbols))
    return out


_BUILTIN_UNIVERSES = {
    "SP500_SAMPLE": [
        "AAPL", "MSFT", "GOOGL", "AMZN", "META", "NVDA", "TSLA", "BRK-B",
        "JPM", "V", "UNH", "JNJ", "WMT", "PG", "HD", "MA", "XOM", "COST",
        "ABBV", "AVGO", "MRK", "PEP", "KO", "BAC", "LLY", "TMO", "MCD",
        "CSCO", "ACN", "ADBE", "ORCL", "CRM", "NKE", "DIS", "QCOM", "INTC",
    ],
    "NIFTY50": [
        "RELIANCE.NS", "TCS.NS", "HDFCBANK.NS", "INFY.NS", "ICICIBANK.NS",
        "HINDUNILVR.NS", "ITC.NS", "BHARTIARTL.NS", "SBIN.NS", "LT.NS",
        "KOTAKBANK.NS", "AXISBANK.NS", "BAJFINANCE.NS", "ASIANPAINT.NS",
        "MARUTI.NS", "HCLTECH.NS", "WIPRO.NS", "TITAN.NS", "ULTRACEMCO.NS",
        "NESTLEIND.NS", "SUNPHARMA.NS", "TATAMOTORS.NS", "TATASTEEL.NS",
        "POWERGRID.NS", "NTPC.NS", "M&M.NS", "BAJAJFINSV.NS", "ONGC.NS",
        "ADANIENT.NS", "JSWSTEEL.NS",
    ],
}


def get_universes() -> dict[str, list[str]]:
    """Combined built-in + CSV-driven universes. Re-evaluated at call-time."""
    merged = {k: list(v) for k, v in _BUILTIN_UNIVERSES.items()}
    for k, v in _load_csv_universes().items():
        merged[k] = v
    return merged


def list_universes() -> dict[str, dict[str, Any]]:
    """Return universe descriptors for the UI: name -> {size}."""
    universes = get_universes()
    return {name: {"size": len(syms)} for name, syms in universes.items()}


# Keep DEFAULT_UNIVERSES around for any historical imports.
DEFAULT_UNIVERSES = _BUILTIN_UNIVERSES


def load_universe(name: str = "ALL") -> dict[str, Any]:
    """Pull current fundamentals for the universe and upsert into DuckDB."""
    today = date.today()
    universes = get_universes()
    if name == "ALL":
        symbols = sorted({s for syms in universes.values() for s in syms})
    else:
        symbols = universes.get(name, [])
    if not symbols:
        return {"loaded": 0, "errors": [{"symbol": "?", "error": "unknown universe"}]}

    inserted = 0
    errors: list[dict[str, str]] = []
    duck.init_db()
    with duck.connection() as conn:
        for sym in symbols:
            try:
                ratios_info = yfs.get_info(sym)
                row = (
                    sym,
                    today,
                    ratios_info.get("sector"),
                    ratios_info.get("industry"),
                    _f(ratios_info.get("marketCap")),
                    _f(ratios_info.get("trailingPE")),
                    _f(ratios_info.get("priceToBook")),
                    _f(ratios_info.get("priceToSalesTrailing12Months")),
                    _f(ratios_info.get("enterpriseToEbitda")),
                    _f(ratios_info.get("returnOnEquity")),
                    None,  # ROCE (not in yfinance directly)
                    _f(ratios_info.get("debtToEquity")),
                    _f(ratios_info.get("currentRatio")),
                    _fcf_yield(ratios_info),
                    _f(ratios_info.get("dividendYield")),
                    _f(ratios_info.get("payoutRatio")),
                    _f(ratios_info.get("revenueGrowth")),
                    _f(ratios_info.get("earningsGrowth")),
                )
                conn.execute(
                    """
                    INSERT OR REPLACE INTO fundamentals_snapshot VALUES
                    (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    row,
                )
                inserted += 1
            except Exception as exc:
                log.warning("Universe load failed for %s: %s", sym, exc)
                errors.append({"symbol": sym, "error": str(exc)})

    return {"loaded": inserted, "errors": errors, "snapshot_date": today.isoformat()}


def _f(v: Any) -> float | None:
    try:
        if v is None:
            return None
        f = float(v)
        if f != f:
            return None
        return f
    except (TypeError, ValueError):
        return None


def _fcf_yield(info: dict) -> float | None:
    fcf = _f(info.get("freeCashflow"))
    mc = _f(info.get("marketCap"))
    if fcf and mc and mc > 0:
        return fcf / mc
    return None


# Allow-listed columns the screener can filter on. Operators come from a fixed
# allow-list; values are bound as parameters.
_FILTERABLE_COLUMNS = {
    "market_cap", "pe", "pb", "ps", "ev_ebitda", "roe", "roce",
    "debt_equity", "current_ratio", "fcf_yield", "dividend_yield",
    "payout_ratio", "rev_growth_5y", "eps_growth_5y",
}
_OPERATORS = {">", "<", ">=", "<=", "=", "!="}


def run_screen(
    filters: list[dict[str, Any]],
    universe: str = "ALL",
    limit: int = 100,
    sort_by: str | None = None,
    sort_dir: str = "desc",
) -> list[dict[str, Any]]:
    """Run a screen. filters = [{"column": "pe", "op": "<", "value": 20}, ...]"""
    if limit < 1 or limit > 1000:
        raise ValueError("limit must be between 1 and 1000")
    if sort_dir.lower() not in ("asc", "desc"):
        raise ValueError("sort_dir must be asc or desc")
    if sort_by and sort_by not in _FILTERABLE_COLUMNS and sort_by != "market_cap":
        raise ValueError(f"sort_by must be one of {sorted(_FILTERABLE_COLUMNS)}")

    where_clauses: list[str] = []
    params: list[Any] = []
    for f in filters:
        col = f.get("column")
        op = f.get("op")
        val = f.get("value")
        if col not in _FILTERABLE_COLUMNS:
            raise ValueError(f"Invalid column: {col}")
        if op not in _OPERATORS:
            raise ValueError(f"Invalid operator: {op}")
        try:
            val_f = float(val)
        except (TypeError, ValueError):
            raise ValueError(f"Filter value must be numeric, got {val}") from None
        # Column name comes from a fixed allow-list, NOT user input.
        where_clauses.append(f"{col} {op} ?")
        params.append(val_f)

    sql_q = """
    WITH latest AS (
        SELECT * FROM fundamentals_snapshot fs
        WHERE snapshot_date = (
            SELECT MAX(snapshot_date) FROM fundamentals_snapshot
            WHERE symbol = fs.symbol
        )
    )
    SELECT * FROM latest
    """
    if where_clauses:
        sql_q += " WHERE " + " AND ".join(where_clauses)
    if sort_by:
        sql_q += f" ORDER BY {sort_by} {sort_dir.upper()} NULLS LAST"
    else:
        sql_q += " ORDER BY market_cap DESC NULLS LAST"
    sql_q += " LIMIT ?"
    params.append(limit)

    duck.init_db()
    with duck.connection() as conn:
        rows = conn.execute(sql_q, params).fetchall()
        cols = [d[0] for d in conn.description]
    return [dict(zip(cols, r)) for r in rows]


# ----- Saved screens -----

def save_screen(name: str, filters: list[dict[str, Any]], universe: str = "ALL") -> int:
    if not name or len(name) > 80:
        raise ValueError("name required (max 80 chars)")
    payload = json.dumps(filters)
    with sql.connection() as conn:
        c = conn.execute(
            "INSERT OR REPLACE INTO saved_screens (name, universe, filters_json) "
            "VALUES (?, ?, ?)",
            (name, universe, payload),
        )
        return int(c.lastrowid or 0)


def list_saved_screens() -> list[dict[str, Any]]:
    with sql.connection() as conn:
        rows = conn.execute(
            "SELECT id, name, universe, filters_json, created_at "
            "FROM saved_screens ORDER BY created_at DESC"
        ).fetchall()
    return [
        {
            "id": r["id"],
            "name": r["name"],
            "universe": r["universe"],
            "filters": json.loads(r["filters_json"]),
            "created_at": r["created_at"],
        }
        for r in rows
    ]


def delete_saved_screen(screen_id: int) -> bool:
    with sql.connection() as conn:
        c = conn.execute("DELETE FROM saved_screens WHERE id = ?", (screen_id,))
        return c.rowcount > 0


PREBUILT_SCREENS = {
    "graham_value": {
        "name": "Graham Value",
        "filters": [
            {"column": "pe", "op": "<", "value": 15},
            {"column": "pb", "op": "<", "value": 1.5},
            {"column": "debt_equity", "op": "<", "value": 100},
        ],
    },
    "garp": {
        "name": "Growth at Reasonable Price",
        "filters": [
            {"column": "pe", "op": "<", "value": 25},
            {"column": "roe", "op": ">", "value": 0.15},
        ],
    },
    "dividend_growth": {
        "name": "Dividend Growth",
        "filters": [
            {"column": "dividend_yield", "op": ">", "value": 0.02},
            {"column": "payout_ratio", "op": "<", "value": 0.7},
        ],
    },
    "deep_value": {
        "name": "Deep Value",
        "filters": [
            {"column": "pb", "op": "<", "value": 1},
            {"column": "ev_ebitda", "op": "<", "value": 8},
        ],
    },
    "high_quality": {
        "name": "High Quality Compounders",
        "filters": [
            {"column": "roe", "op": ">", "value": 0.20},
            {"column": "debt_equity", "op": "<", "value": 75},
            {"column": "fcf_yield", "op": ">", "value": 0.04},
        ],
    },
}
