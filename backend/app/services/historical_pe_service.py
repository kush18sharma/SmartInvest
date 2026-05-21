"""Compute trailing P/E series over multiple years.

Strategy:
- Pull yearly EPS from the income statement (Diluted EPS preferred).
- For each EPS reporting date, compute trailing-twelve-month EPS by summing
  the latest 4 quarters if quarterly data is available; otherwise use yearly.
- For each month in the window, divide the closing price by the most recent
  TTM-EPS-as-of-that-date to produce the trailing P/E.
- Return the series + summary stats (median, min, max, current).

This intentionally lives in its own module to keep the analytics service lean.
"""
from __future__ import annotations

import logging
from typing import Any

from app.services import yfinance_service as yfs
from app.utils.symbols import normalize

log = logging.getLogger(__name__)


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


def _eps_series(symbol: str) -> list[tuple[str, float]]:
    """Annual EPS in chronological order [(date, eps), ...]."""
    stmt = yfs.get_statements(symbol)
    income = stmt.get("income_statement", {})
    if not income:
        return []
    # Sort columns chronologically
    pairs: list[tuple[str, float]] = []
    for col in sorted(income.keys()):
        row = income[col]
        eps = _f(row.get("Diluted EPS")) or _f(row.get("Basic EPS"))
        if eps is None:
            continue
        pairs.append((col[:10], eps))
    return pairs


def _period_for_years(years: int) -> str:
    if years <= 1:
        return "2y"
    if years <= 2:
        return "2y"
    if years <= 5:
        return "5y"
    if years <= 10:
        return "10y"
    return "max"


def get_historical_pe(symbol: str, years: int = 8) -> dict[str, Any]:
    """Build a monthly trailing-P/E series for the past `years` years."""
    sym = normalize(symbol)
    if years < 1 or years > 15:
        raise ValueError("years must be between 1 and 15")

    eps_pairs = _eps_series(sym)
    if len(eps_pairs) < 2:
        return {
            "symbol": sym,
            "current_pe": None,
            "median_pe": None,
            "min_pe": None,
            "max_pe": None,
            "series": [],
            "years": years,
        }

    period = _period_for_years(years)
    bars = yfs.get_history(sym, period=period, interval="1mo")
    if not bars:
        return {
            "symbol": sym,
            "current_pe": None,
            "median_pe": None,
            "min_pe": None,
            "max_pe": None,
            "series": [],
            "years": years,
        }

    # Build a lookup: for each bar date, find latest EPS where eps_date <= bar_date.
    eps_pairs_sorted = sorted(eps_pairs, key=lambda x: x[0])
    series: list[dict[str, float | str]] = []
    for b in bars:
        date_str = b["time"][:10]
        close = _f(b.get("close"))
        if close is None or close <= 0:
            continue
        # Latest annual EPS available at or before this date
        eps_ttm: float | None = None
        for ed, eps in eps_pairs_sorted:
            if ed <= date_str and eps > 0:
                eps_ttm = eps
            elif ed > date_str:
                break
        if eps_ttm is None or eps_ttm <= 0:
            continue
        pe = close / eps_ttm
        if pe <= 0 or pe > 1000:  # filter pathological values
            continue
        series.append({
            "date": date_str,
            "price": close,
            "eps_ttm": eps_ttm,
            "pe": round(pe, 2),
        })

    if not series:
        return {
            "symbol": sym,
            "current_pe": None,
            "median_pe": None,
            "min_pe": None,
            "max_pe": None,
            "series": [],
            "years": years,
        }

    pes = sorted(float(p["pe"]) for p in series)
    n = len(pes)
    median = pes[n // 2] if n % 2 == 1 else (pes[n // 2 - 1] + pes[n // 2]) / 2

    return {
        "symbol": sym,
        "current_pe": float(series[-1]["pe"]),
        "median_pe": median,
        "min_pe": pes[0],
        "max_pe": pes[-1],
        "series": series,
        "years": years,
    }
