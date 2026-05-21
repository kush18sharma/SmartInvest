"""Peer comparison: side-by-side ratios for sector-mates from the screener universe."""
from __future__ import annotations

import logging
from typing import Any

from app.db import duck
from app.services import yfinance_service as yfs

log = logging.getLogger(__name__)

# Columns to compare across peers
PEER_COLUMNS = [
    "symbol", "market_cap", "pe", "pb", "ps", "ev_ebitda",
    "roe", "debt_equity", "current_ratio", "fcf_yield",
    "dividend_yield", "payout_ratio", "rev_growth_5y", "eps_growth_5y",
]


def get_peers(symbol: str, limit: int = 10) -> dict[str, Any]:
    """Return rows from fundamentals_snapshot in the same sector as `symbol`,
    plus the focal symbol itself, ordered by market cap descending.
    """
    sym = symbol.upper().strip()
    info = yfs.get_info(sym)
    sector = info.get("sector")
    industry = info.get("industry")
    if not sector:
        return {
            "symbol": sym, "sector": None, "industry": None,
            "peers": [], "note": "Sector unknown for this ticker.",
        }

    if limit < 1 or limit > 50:
        raise ValueError("limit must be between 1 and 50")

    cols_csv = ", ".join(PEER_COLUMNS + ["sector", "industry", "snapshot_date"])
    # Latest snapshot per symbol, scoped to sector.
    query = f"""
    WITH latest AS (
        SELECT * FROM fundamentals_snapshot fs
        WHERE snapshot_date = (
            SELECT MAX(snapshot_date) FROM fundamentals_snapshot
            WHERE symbol = fs.symbol
        )
    )
    SELECT {cols_csv} FROM latest
    WHERE sector = ?
    ORDER BY market_cap DESC NULLS LAST
    LIMIT ?
    """
    duck.init_db()
    with duck.connection() as conn:
        rows = conn.execute(query, [sector, limit]).fetchall()
        col_names = [d[0] for d in conn.description]

    peers = [dict(zip(col_names, r)) for r in rows]

    # If the focal symbol isn't in the universe yet, append a best-effort row
    # from live info so the UI can still show it next to peers.
    if not any(p["symbol"] == sym for p in peers):
        try:
            from app.services import analytics_service as ana
            r = ana.get_key_ratios(sym)
            peers.insert(0, {
                "symbol": sym,
                "sector": sector,
                "industry": industry,
                "market_cap": r.get("market_cap"),
                "pe": r.get("pe"),
                "pb": r.get("pb"),
                "ps": r.get("ps"),
                "ev_ebitda": r.get("ev_ebitda"),
                "roe": r.get("roe"),
                "debt_equity": r.get("debt_equity"),
                "current_ratio": r.get("current_ratio"),
                "fcf_yield": (r.get("fcf") / r.get("market_cap"))
                    if (r.get("fcf") and r.get("market_cap")) else None,
                "dividend_yield": r.get("dividend_yield"),
                "payout_ratio": r.get("payout_ratio"),
                "rev_growth_5y": None,
                "eps_growth_5y": None,
                "snapshot_date": None,
            })
        except Exception as exc:
            log.warning("Live peer enrichment failed for %s: %s", sym, exc)

    # Sector medians for context
    def median(values: list[float | None]) -> float | None:
        nums = sorted([v for v in values if v is not None])
        if not nums:
            return None
        n = len(nums)
        return nums[n // 2] if n % 2 == 1 else (nums[n // 2 - 1] + nums[n // 2]) / 2

    metric_cols = [c for c in PEER_COLUMNS if c != "symbol"]
    medians = {c: median([p.get(c) for p in peers]) for c in metric_cols}

    return {
        "symbol": sym,
        "sector": sector,
        "industry": industry,
        "peers": peers,
        "medians": medians,
    }
