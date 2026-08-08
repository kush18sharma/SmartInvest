"""Global market boards: multi-asset quote blocks and regional movers.

Two upstream paths, both yfinance:

- Boards call `yf.download` once for the whole screen. One batched request
  covers indices, currency pairs, futures, bond yields, ETFs, crypto and
  equities on any exchange, which is why the board is not built on
  `get_quote` — that would be one HTTP round-trip per row.
- Movers call Yahoo's equity screener with a region filter. The raw feed is
  noisy (microcaps pinned at their circuit limit, cross-listings with broken
  percentages), so every region carries its own market-cap and price floor.

Prices are the last two daily closes, so "change" means change on the previous
close — the same basis as the rest of the terminal.
"""
from __future__ import annotations

import hashlib
import logging
import re
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any

import pandas as pd
import yfinance as yf

from app.db import sqlite as sql
from app.db.markets_schema import ensure_markets_tables
from app.utils.cache import get_cache
from app.utils.symbols import display_currency, normalize

log = logging.getLogger(__name__)

BOARD_TTL = 60
MOVERS_TTL = 300
# One board request is one screen's worth of symbols. The cap is a guard
# against a pathological block, not a target.
MAX_BOARD_SYMBOLS = 200
# yfinance threads internally; chunking keeps any single request modest.
_DOWNLOAD_CHUNK = 60
MAX_LABEL_LEN = 48
# One paste of tickers. Above this it isn't a watchlist, it's a screener.
MAX_BULK_SYMBOLS = 50


# ---------- Blocks ----------

# Ordered: the Markets screen lays blocks out in this sequence.
BLOCKS: dict[str, str] = {
    "indices": "Stock Indices",
    "forex": "Forex",
    "commodities": "Commodities",
    "bonds": "Bonds",
    "etfs": "ETFs",
    "crypto": "Cryptocurrencies",
    "india": "India",
    "china": "China",
    "us": "United States",
    # None of these three is a board on the Markets screen. "movers" is the set
    # of indices Home shows movers for; "watchlist" is the user's own list,
    # which lives in its own table (see the adapter below) and appears on Home;
    # "earnings" is the list the results calendar covers.
    "movers": "Movers Focus",
    "watchlist": "Watchlist",
    "earnings": "Earnings Calendar",
}

WATCHLIST_BLOCK = "watchlist"
EARNINGS_BLOCK = "earnings"

MARKET_BLOCKS = [
    b for b in BLOCKS if b not in ("movers", WATCHLIST_BLOCK, EARNINGS_BLOCK)
]

SEEDS: dict[str, list[tuple[str, str]]] = {
    "indices": [
        ("^GSPC", "S&P 500"), ("^DJI", "Dow Jones"), ("^IXIC", "Nasdaq"),
        ("^RUT", "Russell 2000"), ("^VIX", "CBOE Volatility"),
        ("^FTSE", "FTSE 100"), ("^GDAXI", "DAX"), ("^FCHI", "CAC 40"),
        ("^N225", "Nikkei 225"), ("^HSI", "Hang Seng"),
        ("000001.SS", "Shanghai Composite"),
        ("^NSEI", "Nifty 50"), ("^BSESN", "Sensex"),
    ],
    "forex": [
        ("EURUSD=X", "EUR/USD"), ("GBPUSD=X", "GBP/USD"), ("USDJPY=X", "USD/JPY"),
        ("USDCHF=X", "USD/CHF"), ("USDCAD=X", "USD/CAD"), ("AUDUSD=X", "AUD/USD"),
        ("NZDUSD=X", "NZD/USD"), ("USDINR=X", "USD/INR"), ("EURGBP=X", "EUR/GBP"),
        ("EURJPY=X", "EUR/JPY"),
    ],
    "commodities": [
        ("GC=F", "Gold"), ("SI=F", "Silver"), ("PL=F", "Platinum"),
        ("PA=F", "Palladium"), ("HG=F", "Copper"), ("CL=F", "Crude Oil WTI"),
        ("BZ=F", "Brent Crude"), ("NG=F", "Natural Gas"), ("RB=F", "RBOB Gasoline"),
    ],
    "bonds": [
        ("^TNX", "US 10Y Yield"), ("^TYX", "US 30Y Yield"),
        ("^FVX", "US 5Y Yield"), ("^IRX", "US 13W Yield"),
        ("TLT", "iShares 20+ Year"), ("IEF", "iShares 7-10 Year"),
        ("SHY", "iShares 1-3 Year"), ("BND", "Vanguard Total Bond"),
        ("AGG", "iShares Core US Agg"),
    ],
    "etfs": [
        ("SPY", "SPDR S&P 500"), ("QQQ", "Invesco QQQ"), ("IWM", "iShares Russell 2000"),
        ("VTI", "Vanguard Total Market"), ("VOO", "Vanguard S&P 500"),
        ("EFA", "iShares MSCI EAFE"), ("EEM", "iShares MSCI EM"),
        ("GLD", "SPDR Gold Shares"), ("XLE", "Energy Select"),
        ("XLK", "Technology Select"), ("XLF", "Financial Select"),
        ("XLV", "Health Care Select"),
    ],
    "crypto": [
        ("BTC-USD", "Bitcoin"), ("ETH-USD", "Ethereum"), ("BNB-USD", "BNB"),
        ("SOL-USD", "Solana"), ("XRP-USD", "XRP"), ("ADA-USD", "Cardano"),
        ("DOGE-USD", "Dogecoin"), ("LINK-USD", "Chainlink"), ("DOT-USD", "Polkadot"),
    ],
    "india": [
        ("RELIANCE.NS", "Reliance"), ("TCS.NS", "Tata Consultancy"),
        ("HDFCBANK.NS", "HDFC Bank"), ("INFY.NS", "Infosys"),
        ("HINDUNILVR.NS", "Hindustan Unilever"), ("ICICIBANK.NS", "ICICI Bank"),
        ("SBIN.NS", "State Bank of India"), ("BHARTIARTL.NS", "Bharti Airtel"),
        ("ITC.NS", "ITC"),
    ],
    "china": [
        ("BABA", "Alibaba Group"), ("PDD", "PDD Holdings"), ("JD", "JD.com"),
        ("BIDU", "Baidu"), ("NIO", "NIO"), ("LI", "Li Auto"),
        ("XPEV", "XPeng"), ("BILI", "Bilibili"), ("NTES", "NetEase"),
    ],
    "us": [
        ("AAPL", "Apple"), ("MSFT", "Microsoft"), ("GOOGL", "Alphabet"),
        ("AMZN", "Amazon"), ("NVDA", "NVIDIA"), ("META", "Meta Platforms"),
        ("TSLA", "Tesla"), ("JPM", "JPMorgan Chase"), ("V", "Visa"),
    ],
    "movers": [
        ("^GSPC", "S&P 500"), ("^NSEI", "Nifty 50"),
    ],
}


def seed_defaults() -> int:
    """Insert any seed row that is missing. Idempotent, so a user's own edits
    survive every restart — only symbols they deleted come back, and only if
    they were seeds."""
    ensure_markets_tables()
    inserted = 0
    with sql.connection() as conn:
        for block, items in SEEDS.items():
            for order, (symbol, label) in enumerate(items):
                c = conn.execute(
                    "INSERT OR IGNORE INTO market_block_items "
                    "(block, symbol, label, sort_order) VALUES (?, ?, ?, ?)",
                    (block, symbol, label, order),
                )
                inserted += c.rowcount
    inserted += seed_earnings_from_watchlist()
    if inserted:
        log.info("markets: seeded %d block items", inserted)
    return inserted


def seed_earnings_from_watchlist() -> int:
    """Hand the earnings list the watchlist, once.

    The results calendar used to be "whatever is on the watchlist". It is now
    its own list so the two can diverge — the names you want to be at your desk
    for are not the names you want quoted all day. Starting empty would blank a
    calendar that had a dozen tickers in it yesterday, so it inherits at the
    moment of the split and goes its own way after.

    Once, and not once per empty block: without the marker, clearing the list
    would refill it on the next restart.
    """
    ensure_markets_tables()
    with sql.connection() as conn:
        first_run = conn.execute(
            "INSERT OR IGNORE INTO market_block_seeds (block) VALUES (?)",
            (EARNINGS_BLOCK,),
        ).rowcount
        if not first_run:
            return 0
        rows = conn.execute(
            "SELECT symbol FROM watchlist ORDER BY sort_order, id"
        ).fetchall()
        for order, row in enumerate(rows):
            conn.execute(
                "INSERT OR IGNORE INTO market_block_items "
                "(block, symbol, label, sort_order) VALUES (?, ?, ?, ?)",
                (EARNINGS_BLOCK, row["symbol"], row["symbol"], order),
            )
    return len(rows)


def _validate_block(block: str) -> str:
    b = (block or "").strip().lower()
    if b not in BLOCKS:
        raise ValueError(f"Unknown block: {block!r}")
    return b


# ---------- The watchlist, borrowed rather than copied ----------
#
# The watchlist predates the board machinery and has its own table, which the
# Research panel reads and writes directly. Home wants the same list quoted the
# way a board is — one batched call for the whole screen — so the board treats
# `watchlist` as a block and forwards to that table. Two views, one list: a
# symbol added on Home is in Research when you get there, and vice versa.
#
# Rows carry no label. The board falls back to the symbol, which is what a
# ticker list wants to show anyway, and it saves a name lookup per row.

def _list_watchlist() -> list[dict[str, Any]]:
    with sql.connection() as conn:
        rows = conn.execute(
            "SELECT id, symbol FROM watchlist ORDER BY sort_order, id"
        ).fetchall()
    return [
        {"id": r["id"], "block": WATCHLIST_BLOCK, "symbol": r["symbol"], "label": ""}
        for r in rows
    ]


def _add_to_watchlist(symbol: str) -> dict[str, Any]:
    with sql.connection() as conn:
        if conn.execute(
            "SELECT id FROM watchlist WHERE symbol = ?", (symbol,)
        ).fetchone():
            raise ValueError(f"{symbol} is already in {BLOCKS[WATCHLIST_BLOCK]}")
        cur = conn.execute("INSERT INTO watchlist (symbol) VALUES (?)", (symbol,))
        item_id = cur.lastrowid
    return {
        "id": item_id, "block": WATCHLIST_BLOCK, "symbol": symbol, "label": symbol,
    }


def _remove_from_watchlist(item_id: int) -> bool:
    with sql.connection() as conn:
        return conn.execute(
            "DELETE FROM watchlist WHERE id = ?", (item_id,)
        ).rowcount > 0


def list_block(block: str) -> list[dict[str, Any]]:
    b = _validate_block(block)
    ensure_markets_tables()
    if b == WATCHLIST_BLOCK:
        return _list_watchlist()
    with sql.connection() as conn:
        rows = conn.execute(
            "SELECT id, block, symbol, label FROM market_block_items "
            "WHERE block = ? ORDER BY sort_order, id",
            (b,),
        ).fetchall()
    return [dict(r) for r in rows]


def list_blocks(blocks: list[str] | None = None) -> list[dict[str, Any]]:
    """Block definitions with their symbols, in display order."""
    wanted = [_validate_block(b) for b in blocks] if blocks else MARKET_BLOCKS
    return [
        {"id": b, "title": BLOCKS[b], "items": list_block(b)}
        for b in wanted
    ]


def add_item(block: str, symbol: str, label: str = "") -> dict[str, Any]:
    b = _validate_block(block)
    sym = normalize(symbol)
    clean_label = (label or "").strip()[:MAX_LABEL_LEN]
    ensure_markets_tables()
    if b == WATCHLIST_BLOCK:
        return _add_to_watchlist(sym)
    with sql.connection() as conn:
        existing = conn.execute(
            "SELECT id FROM market_block_items WHERE block = ? AND symbol = ?",
            (b, sym),
        ).fetchone()
        if existing:
            raise ValueError(f"{sym} is already in {BLOCKS[b]}")
        next_order = conn.execute(
            "SELECT COALESCE(MAX(sort_order), -1) + 1 AS n FROM market_block_items "
            "WHERE block = ?",
            (b,),
        ).fetchone()["n"]
        cur = conn.execute(
            "INSERT INTO market_block_items (block, symbol, label, sort_order) "
            "VALUES (?, ?, ?, ?)",
            (b, sym, clean_label or sym, next_order),
        )
        item_id = cur.lastrowid
    return {"id": item_id, "block": b, "symbol": sym, "label": clean_label or sym}


def remove_item(block: str, item_id: int) -> bool:
    b = _validate_block(block)
    ensure_markets_tables()
    if b == WATCHLIST_BLOCK:
        return _remove_from_watchlist(item_id)
    with sql.connection() as conn:
        c = conn.execute(
            "DELETE FROM market_block_items WHERE block = ? AND id = ?", (b, item_id)
        )
        return c.rowcount > 0


def add_items(block: str, symbols: str) -> dict[str, Any]:
    """Add one symbol or a pasted list of them: "AAPL, MSFT NVDA".

    Partial success is the normal case rather than an error — paste eight
    tickers where two are already tracked and you want the other six added,
    with a note about the two. So this reports per symbol instead of raising,
    except for an unusable block, which is a caller bug.
    """
    b = _validate_block(block)
    added: list[dict[str, Any]] = []
    skipped: list[dict[str, str]] = []
    for raw in _split_symbols(symbols):
        try:
            added.append(add_item(b, raw))
        except ValueError as e:
            skipped.append({"symbol": raw.upper(), "reason": str(e)})
    if not added and not skipped:
        raise ValueError("No symbols given")
    return {"added": added, "skipped": skipped}


def _split_symbols(text: str) -> list[str]:
    """Split on commas and whitespace, keeping order and dropping repeats.

    De-duplicating here means pasting the same ticker twice reads as one add
    rather than an add plus a confusing "already tracked".
    """
    seen: set[str] = set()
    out: list[str] = []
    for part in re.split(r"[,\s]+", text or ""):
        token = part.strip()
        if not token or token.upper() in seen:
            continue
        seen.add(token.upper())
        out.append(token)
    return out[:MAX_BULK_SYMBOLS]


# ---------- Board quotes ----------

def _frame_for(df: pd.DataFrame, symbol: str) -> pd.DataFrame | None:
    """Pull one symbol's OHLC frame out of whatever shape yfinance returned.

    The column layout differs between one symbol and many, and between
    yfinance versions, so probe both levels of the MultiIndex before giving up.
    """
    if df is None or getattr(df, "empty", True):
        return None
    try:
        if isinstance(df.columns, pd.MultiIndex):
            if symbol in df.columns.get_level_values(0):
                return df[symbol]
            if symbol in df.columns.get_level_values(-1):
                return df.xs(symbol, axis=1, level=-1)
            return None
        return df
    except Exception:  # noqa: BLE001 - a malformed frame is a miss, not a crash
        return None


def _float(v: Any) -> float | None:
    try:
        if v is None:
            return None
        f = float(v)
        return None if pd.isna(f) else f
    except (TypeError, ValueError):
        return None


def _row_from_frame(sub: pd.DataFrame | None) -> dict[str, Any] | None:
    if sub is None or "Close" not in sub:
        return None
    closes = sub["Close"].dropna()
    if closes.empty:
        return None

    last = _float(closes.iloc[-1])
    prev = _float(closes.iloc[-2]) if len(closes) >= 2 else None
    if last is None:
        return None

    latest = closes.index[-1]

    def field(name: str) -> float | None:
        if name not in sub:
            return None
        try:
            return _float(sub[name].loc[latest])
        except Exception:  # noqa: BLE001
            return None

    change = last - prev if prev is not None else None
    change_pct = (change / prev * 100) if change is not None and prev else None
    return {
        "last": last,
        "previous_close": prev,
        "change": change,
        "change_pct": change_pct,
        "high": field("High"),
        "low": field("Low"),
        "volume": field("Volume"),
    }


def _download(symbols: list[str]) -> dict[str, dict[str, Any]]:
    from app.services.yfinance_service import get_session

    out: dict[str, dict[str, Any]] = {}
    session = get_session()
    for i in range(0, len(symbols), _DOWNLOAD_CHUNK):
        chunk = symbols[i : i + _DOWNLOAD_CHUNK]
        try:
            df = yf.download(
                chunk,
                period="5d",
                interval="1d",
                group_by="ticker",
                auto_adjust=False,
                actions=False,
                progress=False,
                threads=True,
                timeout=20,
                session=session,
            )
        except Exception as exc:  # noqa: BLE001 - upstream is best-effort
            log.warning("markets: download failed for %d symbols: %s", len(chunk), exc)
            continue
        for sym in chunk:
            row = _row_from_frame(_frame_for(df, sym))
            if row:
                out[sym] = row
    return out


def quote_symbols(symbols: list[str]) -> dict[str, dict[str, Any]]:
    """Batched quotes for any mix of asset classes, cached as one unit.

    Caching the whole set rather than each symbol is deliberate: a board is
    always requested together, and one key means one SQLite round-trip instead
    of ninety.
    """
    unique = sorted({normalize(s) for s in symbols if s and s.strip()})
    if not unique:
        return {}
    if len(unique) > MAX_BOARD_SYMBOLS:
        raise ValueError(f"too many symbols (max {MAX_BOARD_SYMBOLS})")

    digest = hashlib.sha1(",".join(unique).encode()).hexdigest()[:16]
    key = f"board:{len(unique)}:{digest}"
    return get_cache().get_or_set(key, lambda: _download(unique), ttl=BOARD_TTL)


def get_board(blocks: list[str] | None = None) -> dict[str, Any]:
    """Block definitions with a quote attached to every row."""
    definitions = list_blocks(blocks)
    symbols = [item["symbol"] for d in definitions for item in d["items"]]
    quotes = quote_symbols(symbols) if symbols else {}

    out = []
    for d in definitions:
        rows = []
        for item in d["items"]:
            q = quotes.get(item["symbol"]) or {}
            rows.append({
                "id": item["id"],
                "symbol": item["symbol"],
                "label": item["label"] or item["symbol"],
                "currency": display_currency(item["symbol"]),
                "last": q.get("last"),
                "previous_close": q.get("previous_close"),
                "change": q.get("change"),
                "change_pct": q.get("change_pct"),
                "high": q.get("high"),
                "low": q.get("low"),
            })
        out.append({"id": d["id"], "title": d["title"], "rows": rows})

    return {
        "blocks": out,
        "as_of": datetime.now(timezone.utc).isoformat(timespec="seconds"),
    }


# ---------- Movers ----------

@dataclass(frozen=True)
class MoverRegion:
    """Screener bounds for one market.

    `min_cap` and `min_price` are in the market's own currency, which is why
    they differ by two orders of magnitude between the US and Japan. Without
    them the feed is all microcaps sitting on their daily circuit limit.
    """
    region: str
    exchanges: tuple[str, ...] | None
    min_cap: float
    min_price: float


MOVER_REGIONS: dict[str, MoverRegion] = {
    "^GSPC": MoverRegion("us", ("NMS", "NYQ"), 2e9, 5),
    "^DJI": MoverRegion("us", ("NMS", "NYQ"), 2e9, 5),
    "^IXIC": MoverRegion("us", ("NMS",), 2e9, 5),
    "^RUT": MoverRegion("us", ("NMS", "NYQ"), 3e8, 2),
    "^NSEI": MoverRegion("in", ("NSI",), 5e10, 50),
    "^BSESN": MoverRegion("in", ("BSE",), 5e10, 50),
    "^FTSE": MoverRegion("gb", ("LSE",), 1e9, 1),
    "^GDAXI": MoverRegion("de", ("GER",), 1e10, 5),
    "^FCHI": MoverRegion("fr", ("PAR",), 1e10, 5),
    "^N225": MoverRegion("jp", None, 5e11, 100),
    "^HSI": MoverRegion("hk", ("HKG",), 1e10, 1),
    "000001.SS": MoverRegion("cn", ("SHH", "SHZ"), 5e10, 5),
}

# A percentage this large is a data error (a stale cross-listing, a
# reverse split Yahoo has not folded in), not a mover worth showing.
_MAX_PLAUSIBLE_PCT = 100.0


def mover_indices() -> list[dict[str, str]]:
    """Indices the screener can cover, for the UI's index picker. Labels reuse
    the seed names so the picker and the indices board agree."""
    labels = dict(SEEDS["indices"])
    return [
        {"symbol": sym, "label": labels.get(sym, sym), "region": cfg.region}
        for sym, cfg in MOVER_REGIONS.items()
    ]


def _screen(cfg: MoverRegion, gainers: bool, limit: int) -> list[dict[str, Any]]:
    from yfinance import EquityQuery as Q

    terms = [
        Q("eq", ["region", cfg.region]),
        Q("gt", ["percentchange", 3]) if gainers else Q("lt", ["percentchange", -2.5]),
        Q("gte", ["intradaymarketcap", cfg.min_cap]),
        Q("gte", ["intradayprice", cfg.min_price]),
        Q("gt", ["dayvolume", 15000]),
    ]
    if cfg.exchanges:
        terms.append(Q("is-in", ["exchange", *cfg.exchanges]))

    # Over-fetch: the sanity filter below discards some rows.
    result = yf.screen(
        Q("and", terms),
        sortField="percentchange",
        sortAsc=not gainers,
        size=min(limit * 3, 100),
    )

    rows: list[dict[str, Any]] = []
    for q in (result or {}).get("quotes", []):
        pct = _float(q.get("regularMarketChangePercent"))
        last = _float(q.get("regularMarketPrice"))
        if last is None or pct is None or abs(pct) > _MAX_PLAUSIBLE_PCT:
            continue
        rows.append({
            "symbol": q.get("symbol", ""),
            "name": (q.get("shortName") or q.get("longName") or q.get("symbol") or "")[:60],
            "last": last,
            "change": _float(q.get("regularMarketChange")),
            "change_pct": pct,
            "volume": _float(q.get("regularMarketVolume")),
            "market_cap": _float(q.get("marketCap")),
            "currency": q.get("currency") or "",
            "exchange": q.get("fullExchangeName") or "",
        })
        if len(rows) >= limit:
            break
    return rows


def get_movers(index: str, limit: int = 10) -> dict[str, Any]:
    sym = normalize(index)
    cfg = MOVER_REGIONS.get(sym)
    if cfg is None:
        raise ValueError(f"No movers coverage for {sym}")
    limit = max(1, min(int(limit), 25))

    def fetch() -> dict[str, Any]:
        result: dict[str, Any] = {"gainers": [], "losers": []}
        for direction, gainers in (("gainers", True), ("losers", False)):
            try:
                result[direction] = _screen(cfg, gainers, limit)
            except Exception as exc:  # noqa: BLE001 - screener is best-effort
                log.warning("markets: %s screen failed for %s: %s", direction, sym, exc)
        return result

    data = get_cache().get_or_set(f"movers:{sym}:{limit}", fetch, ttl=MOVERS_TTL)
    return {"index": sym, "region": cfg.region, **data}
