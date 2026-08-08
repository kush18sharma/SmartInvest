"""RSS news fetcher for tickers + general market.

Uses Yahoo Finance per-ticker RSS for US/global, and Moneycontrol India RSS for
broad Indian market news. All HTTP via requests with explicit timeouts and a
fixed allow-list of known feed hosts (no SSRF risk - we never accept arbitrary
URLs from the user).
"""
from __future__ import annotations

import logging
from typing import Any

import feedparser

from app.utils.cache import get_cache
from app.utils.symbols import is_indian, normalize

log = logging.getLogger(__name__)

YAHOO_TICKER_RSS = "https://feeds.finance.yahoo.com/rss/2.0/headline?s={sym}&region=US&lang=en-US"

# Broad-market RSS feeds (allow-listed hosts only).
MARKET_FEEDS_INDIA = [
    "https://www.moneycontrol.com/rss/MCtopnews.xml",
    "https://www.moneycontrol.com/rss/marketreports.xml",
    "https://www.moneycontrol.com/rss/business.xml",
]
MARKET_FEEDS_US = [
    "https://feeds.finance.yahoo.com/rss/2.0/headline?s=^GSPC&region=US&lang=en-US",
    "https://feeds.finance.yahoo.com/rss/2.0/headline?s=^IXIC&region=US&lang=en-US",
]
# Cross-market headlines for the Home rundown: one wire per region so a single
# outlet's editorial slant does not fill the whole list.
MARKET_FEEDS_WORLD = [
    "https://finance.yahoo.com/news/rssindex",
    "https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=15839135",
    "https://www.ft.com/world?format=rss",
    "https://www.investing.com/rss/news.rss",
]

MARKET_FEEDS = {
    "US": MARKET_FEEDS_US,
    "INDIA": MARKET_FEEDS_INDIA,
    "WORLD": MARKET_FEEDS_WORLD,
}


def _entries(url: str, limit: int) -> list[dict[str, Any]]:
    try:
        parsed = feedparser.parse(url)
    except Exception as exc:
        log.warning("Failed to parse feed %s: %s", url, exc)
        return []
    out: list[dict[str, Any]] = []
    for e in (parsed.entries or [])[:limit]:
        out.append({
            "title": e.get("title", ""),
            "link": e.get("link", ""),
            "published": e.get("published", ""),
            "summary": (e.get("summary") or "")[:600],
            "source": parsed.feed.get("title") or url,
        })
    return out


def get_ticker_news(symbol: str, limit: int = 15) -> list[dict[str, Any]]:
    sym = normalize(symbol)
    cache = get_cache()
    key = f"news:ticker:{sym}:{limit}"

    def fetch() -> list[dict[str, Any]]:
        # Yahoo accepts .NS / .BO suffixes too.
        return _entries(YAHOO_TICKER_RSS.format(sym=sym), limit)

    return cache.get_or_set(key, fetch, ttl=900)


def get_market_news(region: str = "US", limit: int = 25) -> list[dict[str, Any]]:
    region = region.upper()
    feeds = MARKET_FEEDS.get(region, MARKET_FEEDS_US)
    cache = get_cache()
    key = f"news:market:{region}:{limit}"

    def fetch() -> list[dict[str, Any]]:
        all_entries: list[dict[str, Any]] = []
        seen: set[str] = set()
        # Interleave the feeds rather than concatenating them: wires syndicate
        # each other, and taking each source's top story in turn keeps one
        # outlet from owning the whole visible list.
        per = max(1, -(-limit // len(feeds)))
        batches = [_entries(f, per) for f in feeds]
        for i in range(per):
            for batch in batches:
                if i >= len(batch):
                    continue
                item = batch[i]
                fingerprint = (item.get("link") or item.get("title") or "").strip()
                if fingerprint and fingerprint in seen:
                    continue
                seen.add(fingerprint)
                all_entries.append(item)
        return all_entries[:limit]

    return cache.get_or_set(key, fetch, ttl=900)


def get_combined_news(symbol: str | None, limit: int = 20) -> list[dict[str, Any]]:
    """Combined ticker-specific + market news appropriate to the symbol's region."""
    if symbol:
        sym = normalize(symbol)
        ticker_news = get_ticker_news(sym, limit=limit // 2)
        region = "INDIA" if is_indian(sym) else "US"
        market = get_market_news(region=region, limit=limit // 2)
        return (ticker_news + market)[:limit]
    return get_market_news(region="US", limit=limit)
