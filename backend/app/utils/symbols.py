"""Helpers for normalising / classifying tickers across US + India."""
from __future__ import annotations

import re

# Strict allow-list of allowed ticker characters: letters, digits, ., -, ^, &
# '&' is included because real-world tickers (e.g., 'M&M.NS') use it.
# '^' is allowed as a leading character for index tickers ('^GSPC', '^NSEI'),
# which classify() and display_currency() below both depend on.
# Anchored, max length 20 — prevents injection into upstream URLs / SQL / shell.
_TICKER_RE = re.compile(r"^\^?[A-Z0-9][A-Z0-9.\-&]{0,18}$")


def normalize(symbol: str) -> str:
    """Uppercase + trim whitespace. Validate against allow-list."""
    s = (symbol or "").strip().upper()
    if not _TICKER_RE.match(s):
        raise ValueError(f"Invalid ticker symbol: {symbol!r}")
    return s


def classify(symbol: str) -> str:
    """Return one of: 'NSE', 'BSE', 'CRYPTO', 'INDEX', 'US'."""
    s = symbol.upper()
    if s.endswith(".NS"):
        return "NSE"
    if s.endswith(".BO"):
        return "BSE"
    if s.endswith("-USD") or s.endswith("-INR"):
        return "CRYPTO"
    if s.startswith("^"):
        return "INDEX"
    return "US"


def display_currency(symbol: str) -> str:
    cls = classify(symbol)
    if cls in ("NSE", "BSE"):
        return "INR"
    if cls == "INDEX" and symbol.upper() in {"^NSEI", "^BSESN", "^NSEBANK"}:
        return "INR"
    return "USD"


def is_indian(symbol: str) -> bool:
    return classify(symbol) in ("NSE", "BSE")
