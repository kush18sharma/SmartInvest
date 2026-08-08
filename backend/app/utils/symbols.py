"""Helpers for normalising / classifying tickers across US + India."""
from __future__ import annotations

import re

# Strict allow-list of allowed ticker characters: letters, digits, ., -, ^, &, =
# '&' is included because real-world tickers (e.g., 'M&M.NS') use it.
# '^' is allowed as a leading character for index tickers ('^GSPC', '^NSEI'),
# which classify() and display_currency() below both depend on.
# '=' is allowed because Yahoo suffixes currency pairs with '=X' ('EURUSD=X')
# and futures with '=F' ('GC=F').
# Anchored, max length 20 — prevents injection into upstream URLs / SQL / shell.
_TICKER_RE = re.compile(r"^\^?[A-Z0-9][A-Z0-9.\-&=]{0,18}$")

# Non-USD indices we quote directly. Yahoo does not report a currency on the
# index itself, so the mapping has to live somewhere.
_INDEX_CURRENCY = {
    "^NSEI": "INR",
    "^BSESN": "INR",
    "^NSEBANK": "INR",
    "^FTSE": "GBP",
    "^GDAXI": "EUR",
    "^FCHI": "EUR",
    "^STOXX50E": "EUR",
    "^N225": "JPY",
    "^HSI": "HKD",
    "^AXJO": "AUD",
    "^KS11": "KRW",
    "^TWII": "TWD",
    "^BVSP": "BRL",
    "000001.SS": "CNY",
    "399001.SZ": "CNY",
}

# Exchange suffix → trading currency, for equities listed outside the US.
_SUFFIX_CURRENCY = {
    ".NS": "INR", ".BO": "INR",
    ".L": "GBP",
    ".DE": "EUR", ".F": "EUR", ".PA": "EUR", ".AS": "EUR", ".MI": "EUR", ".MC": "EUR",
    ".SW": "CHF",
    ".T": "JPY",
    ".HK": "HKD",
    ".SS": "CNY", ".SZ": "CNY",
    ".KS": "KRW",
    ".TW": "TWD",
    ".AX": "AUD",
    ".TO": "CAD",
    ".SA": "BRL",
}


def normalize(symbol: str) -> str:
    """Uppercase + trim whitespace. Validate against allow-list."""
    s = (symbol or "").strip().upper()
    if not _TICKER_RE.match(s):
        raise ValueError(f"Invalid ticker symbol: {symbol!r}")
    return s


def classify(symbol: str) -> str:
    """Return one of: 'NSE', 'BSE', 'FX', 'FUTURE', 'CRYPTO', 'INDEX', 'US'."""
    s = symbol.upper()
    if s.endswith(".NS"):
        return "NSE"
    if s.endswith(".BO"):
        return "BSE"
    # Checked before CRYPTO and INDEX: '=' only ever appears in these two forms.
    if s.endswith("=X"):
        return "FX"
    if s.endswith("=F"):
        return "FUTURE"
    if s.endswith("-USD") or s.endswith("-INR"):
        return "CRYPTO"
    if s.startswith("^"):
        return "INDEX"
    return "US"


def display_currency(symbol: str) -> str:
    s = symbol.upper()
    cls = classify(s)
    if cls in ("NSE", "BSE"):
        return "INR"
    if cls == "INDEX":
        return _INDEX_CURRENCY.get(s, "USD")
    if cls == "FX":
        # 'EURUSD=X' is priced in USD; Yahoo's short form 'INR=X' means USD/INR
        # and is priced in INR.
        pair = s[:-2]
        if len(pair) == 6:
            return pair[3:]
        if len(pair) == 3:
            return pair
        return "USD"
    if cls == "FUTURE":
        # The contracts we quote (metals, energy) all settle on US venues.
        return "USD"
    if cls == "CRYPTO":
        return "INR" if s.endswith("-INR") else "USD"
    if s in _INDEX_CURRENCY:
        return _INDEX_CURRENCY[s]
    for suffix, currency in _SUFFIX_CURRENCY.items():
        if s.endswith(suffix):
            return currency
    return "USD"


def is_indian(symbol: str) -> bool:
    return classify(symbol) in ("NSE", "BSE")
