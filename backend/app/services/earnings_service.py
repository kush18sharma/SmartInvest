"""Earnings calendar service.

Walks the user's watchlist and queries each ticker's upcoming earnings date
via yfinance. Results cached per-symbol to respect rate limits.
"""
from __future__ import annotations

import logging
from datetime import date, datetime, timedelta
from typing import Any

import yfinance as yf

from app.db import sqlite as sql
from app.utils.cache import get_cache
from app.utils.symbols import normalize

log = logging.getLogger(__name__)

EARNINGS_CACHE_TTL = 6 * 3600  # 6 hours


def _parse_date(v: Any) -> date | None:
    if v is None:
        return None
    if isinstance(v, datetime):
        return v.date()
    if isinstance(v, date):
        return v
    try:
        return datetime.fromisoformat(str(v)[:10]).date()
    except Exception:
        return None


def _fetch_one(symbol: str) -> dict[str, Any]:
    sym = normalize(symbol)
    cache = get_cache()
    key = f"earnings:{sym}"
    cached = cache.get(key)
    if cached is not None:
        return cached

    result: dict[str, Any] = {
        "symbol": sym,
        "name": None,
        "earnings_date": None,
        "eps_estimate": None,
        "revenue_estimate": None,
    }
    try:
        t = yf.Ticker(sym)
        cal = t.calendar
        if cal is None:
            cache.set(key, result, EARNINGS_CACHE_TTL)
            return result

        # yfinance returns either a dict or a DataFrame depending on version.
        if isinstance(cal, dict):
            ed_raw = cal.get("Earnings Date")
            if isinstance(ed_raw, list) and ed_raw:
                ed = _parse_date(ed_raw[0])
            else:
                ed = _parse_date(ed_raw)
            eps_est = cal.get("Earnings Average")
            rev_est = cal.get("Revenue Average")
        else:
            try:
                ed_raw = cal.loc["Earnings Date"].iloc[0] if "Earnings Date" in cal.index else None
                ed = _parse_date(ed_raw)
                eps_est = cal.loc["Earnings Average"].iloc[0] if "Earnings Average" in cal.index else None
                rev_est = cal.loc["Revenue Average"].iloc[0] if "Revenue Average" in cal.index else None
            except Exception:
                ed = eps_est = rev_est = None

        try:
            info = t.fast_info
            result["name"] = getattr(info, "long_name", None) or getattr(info, "short_name", None)
        except Exception:
            result["name"] = None

        result["earnings_date"] = ed.isoformat() if isinstance(ed, date) else None
        try:
            result["eps_estimate"] = float(eps_est) if eps_est is not None else None
        except (TypeError, ValueError):
            result["eps_estimate"] = None
        try:
            result["revenue_estimate"] = float(rev_est) if rev_est is not None else None
        except (TypeError, ValueError):
            result["revenue_estimate"] = None
    except Exception as e:
        log.warning("earnings calendar fetch failed for %s: %s", sym, e)

    cache.set(key, result, EARNINGS_CACHE_TTL)
    return result


def get_calendar(days_ahead: int = 30) -> dict[str, Any]:
    """Return upcoming earnings for watchlist tickers within `days_ahead` days."""
    if days_ahead < 1 or days_ahead > 365:
        raise ValueError("days_ahead must be between 1 and 365")

    with sql.connection() as conn:
        rows = conn.execute("SELECT symbol FROM watchlist").fetchall()
    symbols = [r["symbol"] for r in rows]

    today = date.today()
    cutoff = today + timedelta(days=days_ahead)
    items: list[dict[str, Any]] = []

    for sym in symbols:
        info = _fetch_one(sym)
        ed_str = info.get("earnings_date")
        if not ed_str:
            continue
        try:
            ed = datetime.fromisoformat(ed_str).date()
        except ValueError:
            continue
        if ed < today or ed > cutoff:
            continue
        info_out = dict(info)
        info_out["days_until"] = (ed - today).days
        items.append(info_out)

    items.sort(key=lambda r: r.get("earnings_date") or "")
    return {"items": items, "window_days": days_ahead}
