"""When each ticker on the earnings list next reports.

The list is the `earnings` market block — its own thing, editable from the
calendar itself, rather than the watchlist. The names you want to be at your
desk for are not the names you want quoted all day.

Yahoo exposes the same event three ways and they disagree, so the order they
are tried matters:

1. `get_earnings_dates()` — a row per announcement with a real timestamp, which
   is the only source that knows a US company reports at 16:00 after the close
   rather than "sometime on the 29th".
2. `info["earningsTimestamp*"]` — Unix seconds for the same event. A fallback
   for tickers whose earnings-dates table comes back empty.
3. `calendar["Earnings Date"]` — a bare date, and the one to trust least: it is
   the UTC calendar day of that timestamp, so an after-close US report lands on
   the following day. Used only when the other two are silent.

Most forward dates are Yahoo's own projection rather than a company
announcement, which `info["isEarningsDateEstimate"]` flags. That travels with
the row: a widget that says "Thursday 16:00" about a guess is worse than one
that admits it is guessing.

Times are rendered in the exchange's timezone, not the reader's. "15:30 IST"
is where the event actually happens; the same instant shown as 06:00 local to
someone in New York is arithmetic, not information.
"""
from __future__ import annotations

import logging
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from typing import Any
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

import pandas as pd
import yfinance as yf

from app.services import markets_service as ms
from app.utils.cache import get_cache
from app.utils.symbols import normalize

log = logging.getLogger(__name__)

EARNINGS_CACHE_TTL = 6 * 3600
# Bumped when the row shape changes: stale entries from an older shape would
# otherwise be served for six hours after a deploy.
CACHE_VERSION = "v2"
MAX_WINDOW_DAYS = 365
FETCH_WORKERS = 4


def _tz(name: str | None) -> ZoneInfo | timezone:
    if not name:
        return timezone.utc
    try:
        return ZoneInfo(name)
    except (ZoneInfoNotFoundError, ValueError):
        return timezone.utc


def _empty(symbol: str) -> dict[str, Any]:
    return {
        "symbol": symbol,
        "name": None,
        "earnings_at": None,
        "local_date": None,
        "local_time": None,
        "tz_abbrev": None,
        "is_estimate": False,
        "eps_estimate": None,
        "revenue_estimate": None,
    }


def _next_from_earnings_dates(t: yf.Ticker, now: datetime) -> tuple[datetime | None, float | None]:
    """The soonest announcement still ahead of us, with its EPS estimate.

    Rows come newest-first and include past quarters, so this filters to the
    future and takes the earliest of what is left.
    """
    try:
        df = t.get_earnings_dates(limit=12)
    except Exception as e:  # noqa: BLE001 - an absent table is a miss, not a crash
        log.debug("earnings dates unavailable: %s", e)
        return None, None
    if df is None or getattr(df, "empty", True):
        return None, None

    try:
        future = df[df.index > now]
        if future.empty:
            return None, None
        stamp = future.index.min()
        eps = future.loc[stamp].get("EPS Estimate")
        return stamp.to_pydatetime(), _float(eps)
    except Exception as e:  # noqa: BLE001
        log.debug("earnings dates unreadable: %s", e)
        return None, None


def _next_from_info(info: dict[str, Any], now: datetime) -> datetime | None:
    """Same event as a Unix timestamp. `earningsTimestamp` is the current one,
    which may already have passed, so the start of the forward window wins."""
    for key in ("earningsTimestampStart", "earningsTimestamp", "earningsTimestampEnd"):
        raw = info.get(key)
        if not raw:
            continue
        try:
            stamp = datetime.fromtimestamp(int(raw), tz=timezone.utc)
        except (TypeError, ValueError, OSError, OverflowError):
            continue
        if stamp > now:
            return stamp
    return None


def _next_from_calendar(cal: Any) -> date | None:
    """A bare date, from either of the two shapes yfinance has shipped."""
    if cal is None:
        return None
    raw: Any = None
    if isinstance(cal, dict):
        raw = cal.get("Earnings Date")
        if isinstance(raw, list):
            raw = raw[0] if raw else None
    else:
        try:
            if "Earnings Date" in cal.index:
                raw = cal.loc["Earnings Date"].iloc[0]
        except Exception:  # noqa: BLE001
            return None
    return _as_date(raw)


def _as_date(v: Any) -> date | None:
    if isinstance(v, datetime):
        return v.date()
    if isinstance(v, date):
        return v
    if v is None:
        return None
    try:
        return datetime.fromisoformat(str(v)[:10]).date()
    except ValueError:
        return None


def _float(v: Any) -> float | None:
    try:
        if v is None or (isinstance(v, float) and pd.isna(v)):
            return None
        out = float(v)
    except (TypeError, ValueError):
        return None
    return None if pd.isna(out) else out


def _calendar_estimates(cal: Any) -> tuple[float | None, float | None]:
    """EPS and revenue consensus. Only `calendar` carries the revenue side."""
    if isinstance(cal, dict):
        return _float(cal.get("Earnings Average")), _float(cal.get("Revenue Average"))
    if cal is None:
        return None, None
    try:
        eps = cal.loc["Earnings Average"].iloc[0] if "Earnings Average" in cal.index else None
        rev = cal.loc["Revenue Average"].iloc[0] if "Revenue Average" in cal.index else None
        return _float(eps), _float(rev)
    except Exception:  # noqa: BLE001
        return None, None


def next_earnings(symbol: str) -> dict[str, Any]:
    """When `symbol` next reports, in the exchange's own timezone."""
    sym = normalize(symbol)
    cache = get_cache()
    key = f"earnings:{CACHE_VERSION}:{sym}"
    cached = cache.get(key)
    if cached is not None:
        return cached

    row = _empty(sym)
    now = datetime.now(timezone.utc)
    try:
        t = yf.Ticker(sym)

        info: dict[str, Any] = {}
        try:
            info = t.info or {}
        except Exception as e:  # noqa: BLE001
            log.debug("info unavailable for %s: %s", sym, e)

        cal = None
        try:
            cal = t.calendar
        except Exception as e:  # noqa: BLE001
            log.debug("calendar unavailable for %s: %s", sym, e)

        tz = _tz(info.get("exchangeTimezoneName"))
        row["name"] = info.get("longName") or info.get("shortName")
        row["is_estimate"] = bool(info.get("isEarningsDateEstimate", False))

        eps_cal, revenue = _calendar_estimates(cal)
        row["revenue_estimate"] = revenue

        stamp, eps_row = _next_from_earnings_dates(t, now)
        if stamp is None:
            stamp = _next_from_info(info, now)
        row["eps_estimate"] = eps_row if eps_row is not None else eps_cal

        if stamp is not None:
            local = stamp.astimezone(tz)
            row["earnings_at"] = local.isoformat()
            row["local_date"] = local.date().isoformat()
            row["local_time"] = local.strftime("%H:%M")
            row["tz_abbrev"] = local.strftime("%Z") or None
        else:
            # Date-only fallback. No time to show, and the day may be the UTC
            # one rather than the exchange's — see the module docstring.
            day = _next_from_calendar(cal)
            if day is not None:
                row["local_date"] = day.isoformat()
    except Exception as e:  # noqa: BLE001 - one bad ticker must not empty the calendar
        log.warning("earnings lookup failed for %s: %s", sym, e)

    cache.set(key, row, EARNINGS_CACHE_TTL)
    return row


def get_calendar(days_ahead: int = 30) -> dict[str, Any]:
    """Upcoming results for the earnings list, in two buckets.

    `items` answers "what is coming up": everything reporting inside the
    window, soonest first, because that is the top of the list.

    `others` is the rest of the list — no published date, or further out than
    the window. A curated list has to account for every name on it: a ticker
    you added that quietly never appears is one you cannot remove either, and
    the obvious next move is to add it again and be told it is already there.

    Lookups run in parallel because each one is three blocking HTTP calls, and
    a dozen tickers is a minute of dead page on a cold cache if they queue. The
    pool stays small on purpose — Yahoo rate-limits, and a 429 storm would cost
    more than the wait it saved.
    """
    if days_ahead < 1 or days_ahead > MAX_WINDOW_DAYS:
        raise ValueError(f"days_ahead must be between 1 and {MAX_WINDOW_DAYS}")

    tracked = ms.list_block(ms.EARNINGS_BLOCK)
    symbols = [t["symbol"] for t in tracked]

    fetched: list[dict[str, Any]] = []
    if symbols:
        with ThreadPoolExecutor(max_workers=min(FETCH_WORKERS, len(symbols))) as pool:
            fetched = list(pool.map(next_earnings, symbols))

    today = date.today()
    cutoff = today + timedelta(days=days_ahead)
    items: list[dict[str, Any]] = []
    others: list[dict[str, Any]] = []
    for entry, row in zip(tracked, fetched):
        day = _as_date(row.get("local_date"))
        # The id is the list row, not the ticker: it is what removal needs.
        dated = {**row, "id": entry["id"], "days_until": _days_until(day, today)}
        (items if day is not None and today <= day <= cutoff else others).append(dated)

    items.sort(key=lambda r: (r["local_date"], r.get("local_time") or "", r["symbol"]))
    others.sort(key=lambda r: r["symbol"])
    return {
        "items": items,
        "others": others,
        "window_days": days_ahead,
        "tracked": len(tracked),
        "as_of": datetime.now().isoformat(),
    }


def _days_until(day: date | None, today: date) -> int | None:
    """None for an unknown date, and for one already past: a stale "next"
    date from upstream should read as no date rather than as -4 days."""
    if day is None or day < today:
        return None
    return (day - today).days
