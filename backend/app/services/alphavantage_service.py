"""Alpha Vantage fallback for Indian-listed tickers.

yfinance has gaps for many .NS/.BO names — sector, industry, ROE, margins,
sometimes EPS. When ALPHAVANTAGE_API_KEY is present and a key field is null,
we fall back to the OVERVIEW endpoint. Free tier = 25 calls/day; we cache
aggressively (24h) to stay well within limits.

All calls are best-effort: failures return None and never raise.
"""
from __future__ import annotations

import logging
from typing import Any

import requests

from app.config import get_settings
from app.utils.cache import get_cache
from app.utils.symbols import is_indian, normalize

log = logging.getLogger(__name__)

ALPHAVANTAGE_BASE = "https://www.alphavantage.co/query"
AV_CACHE_TTL = 24 * 3600
TIMEOUT_SEC = 10


def _ticker_for_av(symbol: str) -> str:
    """Alpha Vantage uses 'RELIANCE.BSE' rather than 'RELIANCE.BO'.
    NSE uses 'RELIANCE.BSE' too for many names; we try the original first.
    """
    s = normalize(symbol)
    if s.endswith(".BO"):
        return s.replace(".BO", ".BSE")
    if s.endswith(".NS"):
        # NSE symbols on AV often work as-is, but some are .BSE-only.
        return s.replace(".NS", ".BSE")
    return s


def _to_float(v: Any) -> float | None:
    if v is None or v == "None" or v == "-":
        return None
    try:
        f = float(v)
        if f != f:
            return None
        return f
    except (TypeError, ValueError):
        return None


def get_overview(symbol: str) -> dict[str, Any] | None:
    """Fetch company overview (sector/ratios/margins). Returns None on failure."""
    settings = get_settings()
    key = settings.alphavantage_api_key
    if not key:
        return None
    if not is_indian(symbol):
        return None  # we only fall back for Indian tickers

    av_sym = _ticker_for_av(symbol)
    cache = get_cache()
    cache_key = f"av_overview:{av_sym}"
    cached = cache.get(cache_key)
    if cached is not None:
        return cached if cached else None  # cached None stays None

    try:
        resp = requests.get(
            ALPHAVANTAGE_BASE,
            params={"function": "OVERVIEW", "symbol": av_sym, "apikey": key},
            timeout=TIMEOUT_SEC,
        )
        resp.raise_for_status()
        data = resp.json()
    except Exception as e:
        log.warning("Alpha Vantage overview failed for %s: %s", av_sym, e)
        cache.set(cache_key, {}, AV_CACHE_TTL)  # negative cache 24h
        return None

    if not data or "Symbol" not in data or "Note" in data or "Information" in data:
        # Rate-limited or empty response. Negative-cache shorter.
        log.warning("Alpha Vantage empty/limited for %s: %s", av_sym, list(data.keys())[:5])
        cache.set(cache_key, {}, 3600)
        return None

    # Normalize to a yfinance-info-like dict we can splice on top of upstream nulls.
    out = {
        "sector": data.get("Sector") or None,
        "industry": data.get("Industry") or None,
        "longName": data.get("Name") or None,
        "longBusinessSummary": data.get("Description") or None,
        "currency": data.get("Currency") or "INR",
        "country": data.get("Country") or "India",
        "trailingPE": _to_float(data.get("PERatio")),
        "forwardPE": _to_float(data.get("ForwardPE")),
        "priceToBook": _to_float(data.get("PriceToBookRatio")),
        "priceToSalesTrailing12Months": _to_float(data.get("PriceToSalesRatioTTM")),
        "returnOnEquity": _to_float(data.get("ReturnOnEquityTTM")),
        "returnOnAssets": _to_float(data.get("ReturnOnAssetsTTM")),
        "profitMargins": _to_float(data.get("ProfitMargin")),
        "operatingMargins": _to_float(data.get("OperatingMarginTTM")),
        "grossMargins": _to_float(data.get("GrossProfitTTM")),
        "trailingEps": _to_float(data.get("EPS")),
        "bookValue": _to_float(data.get("BookValue")),
        "dividendYield": _to_float(data.get("DividendYield")),
        "payoutRatio": _to_float(data.get("PayoutRatio")),
        "marketCap": _to_float(data.get("MarketCapitalization")),
        "beta": _to_float(data.get("Beta")),
        "52WeekHigh": _to_float(data.get("52WeekHigh")),
        "52WeekLow": _to_float(data.get("52WeekLow")),
        "_source": "alphavantage",
    }
    cache.set(cache_key, out, AV_CACHE_TTL)
    return out


def merge_into(yf_info: dict[str, Any], symbol: str) -> dict[str, Any]:
    """Fill missing keys in yf_info from Alpha Vantage. Original values preserved."""
    if not is_indian(symbol):
        return yf_info
    overview = get_overview(symbol)
    if not overview:
        return yf_info

    out = dict(yf_info)
    filled: list[str] = []
    for k, v in overview.items():
        if k.startswith("_"):
            continue
        existing = out.get(k)
        if existing is None or (isinstance(existing, float) and existing != existing):
            if v is not None:
                out[k] = v
                filled.append(k)
    if filled:
        out["_av_filled"] = filled
        log.info("AV fallback enriched %s with %d fields", symbol, len(filled))
    return out
