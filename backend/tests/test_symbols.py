"""Ticker normalization & classification."""
from __future__ import annotations

import pytest

from app.utils.symbols import classify, display_currency, is_indian, normalize


class TestNormalize:
    def test_uppercase(self):
        assert normalize("aapl") == "AAPL"

    def test_strip_whitespace(self):
        assert normalize("  msft  ") == "MSFT"

    def test_indian_ns(self):
        assert normalize("reliance.ns") == "RELIANCE.NS"

    def test_indian_bo(self):
        assert normalize("infy.bo") == "INFY.BO"

    def test_index(self):
        assert normalize("^gspc") == "^GSPC"

    def test_crypto(self):
        assert normalize("btc-usd") == "BTC-USD"

    def test_ampersand_allowed(self):
        # M&M.NS is a real Indian ticker (Mahindra & Mahindra).
        assert normalize("m&m.ns") == "M&M.NS"

    def test_rejects_empty(self):
        with pytest.raises(ValueError):
            normalize("")

    def test_rejects_too_long(self):
        with pytest.raises(ValueError):
            normalize("ABCDEFGHIJKLMNOPQRSTUVWXYZ")

    def test_rejects_special_chars(self):
        for bad in ["a;b", "$AAPL", "DROP TABLE", "../etc", "<script>", "AAPL'", 'AAPL"']:
            with pytest.raises(ValueError):
                normalize(bad)

    def test_allows_brk_b(self):
        assert normalize("BRK-B") == "BRK-B"

    def test_forex_pair(self):
        assert normalize("eurusd=x") == "EURUSD=X"

    def test_future(self):
        assert normalize("gc=f") == "GC=F"


class TestClassify:
    def test_nse(self):
        assert classify("RELIANCE.NS") == "NSE"

    def test_bse(self):
        assert classify("INFY.BO") == "BSE"

    def test_index(self):
        assert classify("^GSPC") == "INDEX"

    def test_crypto_usd(self):
        assert classify("BTC-USD") == "CRYPTO"

    def test_us_default(self):
        assert classify("AAPL") == "US"

    def test_forex(self):
        assert classify("EURUSD=X") == "FX"

    def test_future(self):
        assert classify("GC=F") == "FUTURE"


class TestCurrency:
    def test_indian_inr(self):
        assert display_currency("RELIANCE.NS") == "INR"
        assert display_currency("INFY.BO") == "INR"

    def test_us_usd(self):
        assert display_currency("AAPL") == "USD"

    def test_index_inr(self):
        assert display_currency("^NSEI") == "INR"
        assert display_currency("^BSESN") == "INR"

    def test_index_usd(self):
        assert display_currency("^GSPC") == "USD"

    def test_foreign_indices(self):
        assert display_currency("^N225") == "JPY"
        assert display_currency("^FTSE") == "GBP"
        assert display_currency("000001.SS") == "CNY"

    def test_forex_quotes_in_the_quote_currency(self):
        assert display_currency("EURUSD=X") == "USD"
        assert display_currency("USDINR=X") == "INR"

    def test_futures_settle_in_usd(self):
        assert display_currency("GC=F") == "USD"

    def test_foreign_listings_by_suffix(self):
        assert display_currency("7203.T") == "JPY"
        assert display_currency("0700.HK") == "HKD"
        assert display_currency("SHEL.L") == "GBP"


class TestIsIndian:
    def test_true_for_nse(self):
        assert is_indian("RELIANCE.NS") is True

    def test_true_for_bse(self):
        assert is_indian("INFY.BO") is True

    def test_false_for_us(self):
        assert is_indian("AAPL") is False

    def test_false_for_index(self):
        assert is_indian("^GSPC") is False
