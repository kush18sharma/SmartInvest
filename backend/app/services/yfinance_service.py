"""yfinance wrapper. All upstream calls cached in TTL cache.

Uses curl_cffi to impersonate Chrome's TLS fingerprint, which dramatically
reduces Yahoo's HTTP 429 rate-limiting against unauthenticated yfinance calls.
Falls back gracefully if curl_cffi is not installed.
"""
from __future__ import annotations

import logging
import random
import time
from threading import Lock
from typing import Any

import pandas as pd
import yfinance as yf

from app.utils.cache import get_cache
from app.utils.symbols import classify, display_currency, normalize

log = logging.getLogger(__name__)

# ---------- Browser-impersonating session (curl_cffi) ----------
_SESSION: Any = None
_SESSION_LOCK = Lock()


def _get_session() -> Any:
    """Return a Chrome-impersonating session, or None if curl_cffi missing."""
    global _SESSION
    if _SESSION is not None:
        return _SESSION
    with _SESSION_LOCK:
        if _SESSION is not None:
            return _SESSION
        try:
            from curl_cffi import requests as cffi_requests  # type: ignore
            _SESSION = cffi_requests.Session(impersonate="chrome")
            log.info("yfinance: using curl_cffi Chrome session (anti-429)")
        except Exception as exc:
            log.warning(
                "curl_cffi not available (%s) — yfinance will use the "
                "default urllib session and may hit Yahoo 429 rate limits. "
                "Install: pip install curl_cffi",
                exc,
            )
            _SESSION = False  # sentinel: tried and failed
    return _SESSION if _SESSION is not False else None


def get_session() -> Any:
    """The shared impersonating session, for callers that talk to yfinance
    directly (batched downloads) rather than through this module."""
    return _get_session()


def _ticker(symbol: str) -> yf.Ticker:
    """Return a yf.Ticker bound to the impersonated session if available."""
    sess = _get_session()
    if sess is not None:
        return yf.Ticker(symbol, session=sess)
    return yf.Ticker(symbol)


# ---------- Light jitter to avoid bursting ----------
_LAST_CALL = [0.0]
_MIN_GAP_S = 0.15  # ~6 req/sec ceiling
_LAST_CALL_LOCK = Lock()


def _throttle() -> None:
    with _LAST_CALL_LOCK:
        gap = time.time() - _LAST_CALL[0]
        if gap < _MIN_GAP_S:
            time.sleep(_MIN_GAP_S - gap + random.uniform(0, 0.05))
        _LAST_CALL[0] = time.time()


# ---------- Helpers ----------

def _safe_float(v: Any) -> float | None:
    try:
        if v is None:
            return None
        f = float(v)
        if pd.isna(f):
            return None
        return f
    except (TypeError, ValueError):
        return None


def _suggest_variants(sym: str) -> list[str]:
    """When a US-style ticker returns nothing, suggest Indian-listed variants."""
    cls = classify(sym)
    if cls == "US" and "." not in sym and "-" not in sym and "^" not in sym:
        return [f"{sym}.NS", f"{sym}.BO"]
    return []


def _safe_get(obj: Any, key: str, default: Any = None) -> Any:
    """Defensive .get() that tolerates yfinance returning non-dict junk
    (False/None/strings) for fast_info / info under transient failures."""
    if obj is None or isinstance(obj, bool):
        return default
    try:
        if hasattr(obj, "get"):
            return obj.get(key, default)
        if isinstance(obj, dict):
            return obj.get(key, default)
    except Exception:
        return default
    return default


def _fi_get(fi: Any, *keys: str) -> Any:
    """yfinance 1.x renamed fast_info fields from snake_case to camelCase.
    Try every alias and return the first non-None hit so this code keeps
    working across yfinance versions."""
    for k in keys:
        v = _safe_get(fi, k)
        if v is not None:
            return v
    return None


class TickerNotFoundError(ValueError):
    """Raised when Yahoo returns a clean empty payload for a symbol
    (i.e. no exception, just no data — typically delisted or wrong region)."""

    def __init__(self, symbol: str, suggestions: list[str] | None = None) -> None:
        self.symbol = symbol
        self.suggestions = suggestions or []
        msg = f"No data found for '{symbol}'. Yahoo returned empty / delisted."
        if self.suggestions:
            msg += f" Did you mean: {', '.join(self.suggestions)}?"
        super().__init__(msg)


class UpstreamUnavailableError(RuntimeError):
    """Raised when yfinance / Yahoo errored during fetch — distinct from
    'symbol does not exist'. Maps to HTTP 503 in routes."""

    def __init__(self, symbol: str, cause: str) -> None:
        self.symbol = symbol
        self.cause = cause
        super().__init__(
            f"Quote service temporarily unavailable for '{symbol}': {cause}. "
            "This is usually transient — retry in a few seconds."
        )


# ---------- Public API ----------

def get_quote(symbol: str) -> dict[str, Any]:
    """Live(ish) quote summary: price, change, volume, key facts."""
    sym = normalize(symbol)
    cache = get_cache()
    key = f"quote:{sym}"

    def fetch() -> dict[str, Any]:
        _throttle()
        ticker = _ticker(sym)

        # Track whether each upstream call SUCCEEDED (returned cleanly, even
        # if empty) vs ERRORED. This lets us distinguish a delisted ticker
        # (clean empty) from a transient Yahoo / yfinance crash.
        fast_info_ok = False
        info_ok = False
        last_err: str | None = None

        last = prev = day_high = day_low = volume = None
        year_high = year_low = market_cap = None
        currency = display_currency(sym)

        try:
            info = ticker.fast_info
            # Field names: snake_case in yfinance <1.0, camelCase in 1.x.
            last = _safe_float(_fi_get(info, "last_price", "lastPrice"))
            prev = _safe_float(_fi_get(info, "previous_close", "previousClose"))
            day_high = _safe_float(_fi_get(info, "day_high", "dayHigh"))
            day_low = _safe_float(_fi_get(info, "day_low", "dayLow"))
            volume = _safe_float(_fi_get(info, "last_volume", "lastVolume"))
            year_high = _safe_float(_fi_get(info, "year_high", "yearHigh"))
            year_low = _safe_float(_fi_get(info, "year_low", "yearLow"))
            market_cap = _safe_float(_fi_get(info, "market_cap", "marketCap"))
            currency = _fi_get(info, "currency") or display_currency(sym)
            fast_info_ok = True
        except Exception as exc:
            last_err = f"fast_info: {exc}"
            log.warning("fast_info failed for %s: %s", sym, exc)

        change = None
        change_pct = None
        if last is not None and prev not in (None, 0):
            change = last - prev
            change_pct = (change / prev) * 100.0

        sector = industry = long_name = short_name = None
        pe = pb = dividend_yield = None
        try:
            info_full = get_info(sym)
            sector = _safe_get(info_full, "sector")
            industry = _safe_get(info_full, "industry")
            long_name = _safe_get(info_full, "longName")
            short_name = _safe_get(info_full, "shortName")
            pe = _safe_float(_safe_get(info_full, "trailingPE"))
            pb = _safe_float(_safe_get(info_full, "priceToBook"))
            dividend_yield = _safe_float(_safe_get(info_full, "dividendYield"))
            if market_cap is None:
                market_cap = _safe_float(_safe_get(info_full, "marketCap"))
            info_ok = True
        except Exception as exc:
            last_err = f"info: {exc}"
            log.debug("get_info failed for %s: %s", sym, exc)

        empty = (
            last is None
            and prev is None
            and long_name is None
            and short_name is None
        )
        if empty:
            # Both upstream calls returned cleanly but with no data → genuinely
            # missing / delisted ticker. Send the UI to the suggestion path.
            if fast_info_ok and info_ok:
                raise TickerNotFoundError(sym, _suggest_variants(sym))
            # At least one call errored (rate limit / Yahoo blip / version
            # bug) — do NOT pretend the ticker doesn't exist.
            raise UpstreamUnavailableError(sym, last_err or "unknown upstream error")

        return {
            "symbol": sym,
            "name": long_name or short_name or sym,
            "last": last,
            "previous_close": prev,
            "change": change,
            "change_pct": change_pct,
            "day_high": day_high,
            "day_low": day_low,
            "year_high": year_high,
            "year_low": year_low,
            "volume": volume,
            "market_cap": market_cap,
            "currency": currency,
            "sector": sector,
            "industry": industry,
            "pe": pe,
            "pb": pb,
            "dividend_yield": dividend_yield,
        }

    return cache.get_or_set(key, fetch)


_INTRADAY_INTERVALS = {"1m", "2m", "5m", "15m", "30m", "60m", "90m", "1h"}
_DAILY_INTERVALS = {"1d", "5d", "1wk", "1mo", "3mo"}
_ALLOWED_PERIODS = {
    "1d", "5d", "1mo", "3mo", "6mo", "ytd", "1y", "2y", "5y", "10y", "max",
}
_ALLOWED_INTERVALS = _INTRADAY_INTERVALS | _DAILY_INTERVALS

# Shorter cache TTLs for intraday so the chart actually updates within the
# trading day. Daily+ bars are stable so cache for hours.
_HISTORY_TTL = {
    "1m": 60, "2m": 60, "5m": 120, "15m": 300, "30m": 300, "60m": 600,
    "90m": 600, "1h": 600,
    "1d": 6 * 3600, "5d": 6 * 3600, "1wk": 24 * 3600,
    "1mo": 24 * 3600, "3mo": 24 * 3600,
}


def get_history(symbol: str, period: str = "1y", interval: str = "1d") -> list[dict]:
    """OHLCV history.

    `period` ∈ {1d, 5d, 1mo, 3mo, 6mo, ytd, 1y, 2y, 5y, 10y, max}.
    `interval` ∈ {intraday: 1m..90m, 1h; daily+: 1d, 5d, 1wk, 1mo, 3mo}.

    For intraday intervals the `time` field is a Unix timestamp (seconds, UTC)
    so the chart can plot bars at minute resolution. For daily+ intervals the
    `time` field is an ISO date string ("YYYY-MM-DD") for stable BusinessDay
    rendering in lightweight-charts.
    """
    sym = normalize(symbol)
    if period not in _ALLOWED_PERIODS:
        raise ValueError(f"period must be one of {sorted(_ALLOWED_PERIODS)}")
    if interval not in _ALLOWED_INTERVALS:
        raise ValueError(f"interval must be one of {sorted(_ALLOWED_INTERVALS)}")

    intraday = interval in _INTRADAY_INTERVALS
    cache = get_cache()
    key = f"hist:{sym}:{period}:{interval}"
    ttl = _HISTORY_TTL.get(interval, 6 * 3600)

    def fetch() -> list[dict]:
        _throttle()
        ticker = _ticker(sym)
        try:
            df: pd.DataFrame = ticker.history(
                period=period, interval=interval, auto_adjust=False
            )
        except Exception as exc:
            log.warning("history failed for %s: %s", sym, exc)
            return []
        if df is None or df.empty:
            return []
        df = df.reset_index().rename(columns={
            "Date": "date",
            "Datetime": "date",
            "Open": "open",
            "High": "high",
            "Low": "low",
            "Close": "close",
            "Adj Close": "adj_close",
            "Volume": "volume",
        })
        out: list[dict] = []
        for _, row in df.iterrows():
            d = row["date"]
            if hasattr(d, "to_pydatetime"):
                d = d.to_pydatetime()
            if intraday:
                # Unix seconds, UTC. lightweight-charts treats numeric `time`
                # as UTCTimestamp.
                ts = d.timestamp() if hasattr(d, "timestamp") else None
                if ts is None:
                    continue
                t_val: int | str = int(ts)
            else:
                t_val = d.strftime("%Y-%m-%d")
            out.append({
                "time": t_val,
                "open": _safe_float(row.get("open")),
                "high": _safe_float(row.get("high")),
                "low": _safe_float(row.get("low")),
                "close": _safe_float(row.get("close")),
                "adj_close": _safe_float(row.get("adj_close")) if "adj_close" in df.columns else None,
                "volume": int(row["volume"]) if not pd.isna(row.get("volume")) else 0,
            })
        # Intraday bars from yfinance can occasionally arrive out of order
        # across timezone boundaries; sort defensively (lightweight-charts
        # rejects unsorted data with `Cannot update oldest data`).
        if intraday:
            out.sort(key=lambda b: b["time"])
        return out

    return cache.get_or_set(key, fetch, ttl=ttl)


def get_statements(symbol: str) -> dict[str, Any]:
    """Income statement, balance sheet, cash flow (annual, last 5 years)."""
    sym = normalize(symbol)
    cache = get_cache()
    key = f"stmt:{sym}"

    def df_to_records(df: pd.DataFrame | None) -> dict[str, dict[str, float | None]]:
        if df is None or df.empty:
            return {}
        out: dict[str, dict[str, float | None]] = {}
        for col in df.columns:
            label = col.strftime("%Y-%m-%d") if hasattr(col, "strftime") else str(col)
            out[label] = {str(idx): _safe_float(val) for idx, val in df[col].items()}
        return out

    def fetch() -> dict[str, Any]:
        _throttle()
        ticker = _ticker(sym)
        try:
            income = ticker.income_stmt
        except Exception:
            income = None
        try:
            balance = ticker.balance_sheet
        except Exception:
            balance = None
        try:
            cashflow = ticker.cashflow
        except Exception:
            cashflow = None
        return {
            "symbol": sym,
            "income_statement": df_to_records(income),
            "balance_sheet": df_to_records(balance),
            "cash_flow": df_to_records(cashflow),
        }

    return cache.get_or_set(key, fetch, ttl=24 * 3600)


def get_info(symbol: str) -> dict[str, Any]:
    """Full info dict (sector, industry, ratios, descriptions).

    For Indian tickers (.NS/.BO), missing fields are filled in from
    Alpha Vantage's OVERVIEW endpoint when ALPHAVANTAGE_API_KEY is set.
    """
    sym = normalize(symbol)
    cache = get_cache()
    key = f"info:{sym}"

    def fetch() -> dict[str, Any]:
        _throttle()
        ticker = _ticker(sym)
        base: dict[str, Any] = {}
        try:
            raw = ticker.info
            # yfinance has historically returned False/None/strings here
            # under transient failures — coerce to dict defensively.
            if isinstance(raw, dict):
                base = dict(raw)
            elif raw and hasattr(raw, "items"):
                try:
                    base = dict(raw)
                except Exception:
                    base = {}
            else:
                base = {}
        except Exception as exc:
            log.warning("info() failed for %s: %s", sym, exc)
            base = {}
        try:
            from app.services.alphavantage_service import merge_into
            return merge_into(base, sym)
        except Exception as exc:
            log.warning("AV merge failed for %s: %s", sym, exc)
            return base

    return cache.get_or_set(key, fetch, ttl=12 * 3600)


def search_symbols(query: str, limit: int = 10) -> list[dict[str, str]]:
    """Use yfinance Search if available; otherwise simple ticker echo."""
    q = (query or "").strip()
    if not q or len(q) > 40:
        return []
    cache = get_cache()
    key = f"search:{q.lower()}:{limit}"

    def fetch() -> list[dict[str, str]]:
        results: list[dict[str, str]] = []
        try:
            sess = _get_session()
            if sess is not None:
                search = yf.Search(q, max_results=limit, session=sess)
            else:
                search = yf.Search(q, max_results=limit)
            for q_item in (search.quotes or [])[:limit]:
                sym = q_item.get("symbol")
                if not sym:
                    continue
                results.append({
                    "symbol": sym,
                    "name": q_item.get("shortname") or q_item.get("longname") or sym,
                    "exchange": q_item.get("exchange") or "",
                    "type": q_item.get("quoteType") or "",
                })
        except Exception as exc:
            log.debug("yf.Search failed for %s: %s", q, exc)
        return results

    return cache.get_or_set(key, fetch, ttl=3600)


def get_dividends(symbol: str) -> list[dict]:
    """Per-share dividend history."""
    sym = normalize(symbol)
    cache = get_cache()
    key = f"div:{sym}"

    def fetch() -> list[dict]:
        _throttle()
        ticker = _ticker(sym)
        try:
            ser = ticker.dividends
        except Exception:
            return []
        if ser is None or ser.empty:
            return []
        out = []
        for d, v in ser.items():
            day = d.strftime("%Y-%m-%d") if hasattr(d, "strftime") else str(d)
            out.append({"date": day, "amount": _safe_float(v)})
        return out

    return cache.get_or_set(key, fetch, ttl=24 * 3600)
