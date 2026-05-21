"""Portfolio performance over time vs benchmarks.

Replays the transaction history day-by-day against historical adjusted closes
to compute portfolio NAV, then normalises to start = 100 and overlays the
chosen benchmarks (S&P 500 + NIFTY 50 by default). NAV is kept per-currency
so we never silently bake in an FX assumption.
"""
from __future__ import annotations

import logging
from datetime import date, datetime
from typing import Any

from app.services import portfolio_service as ps
from app.services import yfinance_service as yfs

log = logging.getLogger(__name__)


def _pick_period(days: int) -> str:
    if days > 365 * 10:
        return "max"
    if days > 365 * 5:
        return "10y"
    if days > 365 * 2:
        return "5y"
    if days > 365:
        return "2y"
    if days > 180:
        return "1y"
    return "6mo"


def get_performance(
    benchmark_us: str = "^GSPC",
    benchmark_in: str = "^NSEI",
) -> dict[str, Any]:
    import pandas as pd

    txs = sorted(ps.list_transactions(), key=lambda r: (r["trade_date"], r["id"]))
    if not txs:
        return {"series": {}, "benchmarks": {}, "period": ""}

    first_date = datetime.strptime(txs[0]["trade_date"], "%Y-%m-%d").date()
    today = date.today()
    days = (today - first_date).days
    if days < 1:
        return {"series": {}, "benchmarks": {}, "period": ""}
    period = _pick_period(days)

    symbols = sorted({t["symbol"] for t in txs})
    price_frames = {}
    for sym in symbols:
        try:
            bars = yfs.get_history(sym, period=period, interval="1d")
            if not bars:
                continue
            df = pd.DataFrame(bars)
            df["dt"] = pd.to_datetime(df["time"])
            df = df.set_index("dt")[["close"]].rename(columns={"close": sym})
            price_frames[sym] = df
        except Exception as exc:
            log.warning("History fetch failed for %s: %s", sym, exc)

    if not price_frames:
        return {"series": {}, "benchmarks": {}, "period": period}

    prices = pd.concat(price_frames.values(), axis=1).sort_index()
    prices = prices[prices.index >= pd.Timestamp(first_date)]
    prices = prices.ffill()

    holdings = {s: 0.0 for s in symbols}
    currency_by_symbol = {t["symbol"]: t["currency"] for t in txs}
    tx_by_date: dict[str, list[dict]] = {}
    for t in txs:
        tx_by_date.setdefault(t["trade_date"], []).append(t)

    nav_rows: list[dict[str, Any]] = []
    for ts in prices.index:
        d_str = ts.strftime("%Y-%m-%d")
        for tx_date in [d for d in list(tx_by_date.keys()) if d <= d_str]:
            for t in tx_by_date.pop(tx_date):
                if t["side"] == "BUY":
                    holdings[t["symbol"]] += t["quantity"]
                else:
                    holdings[t["symbol"]] -= t["quantity"]
        nav_per_ccy: dict[str, float] = {}
        for sym, qty in holdings.items():
            if qty <= 0 or sym not in prices.columns:
                continue
            px = prices.at[ts, sym]
            if px is None or pd.isna(px):
                continue
            ccy = currency_by_symbol.get(sym, "USD")
            nav_per_ccy[ccy] = nav_per_ccy.get(ccy, 0.0) + qty * float(px)
        if nav_per_ccy:
            row: dict[str, Any] = {"date": d_str}
            for ccy, val in nav_per_ccy.items():
                row["nav_" + ccy] = val
            nav_rows.append(row)

    normalized: dict[str, list[dict]] = {}
    if nav_rows:
        ccys = {k.replace("nav_", "") for r in nav_rows for k in r if k != "date"}
        for ccy in ccys:
            base = None
            series: list[dict] = []
            for r in nav_rows:
                v = r.get("nav_" + ccy)
                if v is None:
                    continue
                if base is None and v > 0:
                    base = v
                if base:
                    series.append({"date": r["date"], "value": (v / base) * 100})
            if series:
                normalized[ccy] = series

    benchmarks: dict[str, list[dict]] = {}
    for label, sym in [("S&P 500", benchmark_us), ("NIFTY 50", benchmark_in)]:
        try:
            bars = yfs.get_history(sym, period=period, interval="1d")
            if not bars:
                continue
            base_close = next((b["close"] for b in bars if b["close"]), None)
            if not base_close:
                continue
            benchmarks[label] = [
                {"date": b["time"], "value": (b["close"] / base_close) * 100}
                for b in bars
                if b["close"]
            ]
        except Exception as exc:
            log.warning("Benchmark fetch failed for %s: %s", sym, exc)

    return {"series": normalized, "benchmarks": benchmarks, "period": period}
