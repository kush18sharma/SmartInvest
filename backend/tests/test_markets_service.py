"""Market boards: block storage, board shaping, and the movers sanity filter.

No network: every upstream call is monkeypatched. What is being tested is our
handling of yfinance's output shapes, not yfinance itself.
"""
from __future__ import annotations

import pandas as pd
import pytest

from app.db import sqlite as sql
from app.services import markets_service as ms


@pytest.fixture(autouse=True)
def seeded():
    ms.seed_defaults()
    yield


# ---------- Blocks ----------

class TestBlocks:
    def test_seeding_is_idempotent(self):
        """Startup runs this on every boot; a second run must add nothing."""
        assert ms.seed_defaults() == 0

    def test_lists_market_blocks_in_display_order(self):
        blocks = ms.list_blocks()
        assert [b["id"] for b in blocks] == ms.MARKET_BLOCKS
        assert blocks[0]["title"] == "Stock Indices"
        # 'movers' is a selection, not a board, so it stays out of the default.
        assert "movers" not in [b["id"] for b in blocks]

    def test_seeds_resolve_to_symbols(self):
        forex = ms.list_block("forex")
        assert {i["symbol"] for i in forex} >= {"EURUSD=X", "USDINR=X"}
        assert all(i["label"] for i in forex)

    def test_add_and_remove(self):
        item = ms.add_item("us", "cost", "Costco")
        assert item["symbol"] == "COST"
        assert item["label"] == "Costco"
        assert "COST" in {i["symbol"] for i in ms.list_block("us")}

        assert ms.remove_item("us", item["id"]) is True
        assert "COST" not in {i["symbol"] for i in ms.list_block("us")}

    def test_add_defaults_label_to_symbol(self):
        item = ms.add_item("etfs", "ARKK")
        try:
            assert item["label"] == "ARKK"
        finally:
            ms.remove_item("etfs", item["id"])

    def test_rejects_duplicate(self):
        with pytest.raises(ValueError, match="already in"):
            ms.add_item("us", "AAPL")

    def test_rejects_unknown_block(self):
        with pytest.raises(ValueError, match="Unknown block"):
            ms.add_item("nope", "AAPL")
        with pytest.raises(ValueError):
            ms.list_block("nope")

    def test_rejects_invalid_symbol(self):
        with pytest.raises(ValueError):
            ms.add_item("us", "DROP TABLE")

    def test_remove_reports_miss(self):
        assert ms.remove_item("us", 999_999) is False

    def test_subset_selection(self):
        blocks = ms.list_blocks(["forex", "crypto"])
        assert [b["id"] for b in blocks] == ["forex", "crypto"]


class TestBulkAdd:
    """Pasting a list of tickers, which is how the add box is actually used."""

    def _cleanup(self, result):
        for item in result["added"]:
            ms.remove_item(item["block"], item["id"])

    def test_adds_every_symbol_in_a_pasted_list(self):
        result = ms.add_items("etfs", "ARKK, SCHD  vug")
        try:
            assert [i["symbol"] for i in result["added"]] == ["ARKK", "SCHD", "VUG"]
            assert result["skipped"] == []
        finally:
            self._cleanup(result)

    def test_reports_the_ones_it_declined_and_keeps_the_rest(self):
        # AAPL is already a seed in 'us', so it is the partial-failure case.
        result = ms.add_items("us", "AAPL, COST")
        try:
            assert [i["symbol"] for i in result["added"]] == ["COST"]
            assert [s["symbol"] for s in result["skipped"]] == ["AAPL"]
            assert "already in" in result["skipped"][0]["reason"]
        finally:
            self._cleanup(result)

    def test_a_repeated_ticker_is_one_add_not_a_duplicate_error(self):
        result = ms.add_items("etfs", "ARKK, arkk")
        try:
            assert len(result["added"]) == 1
            assert result["skipped"] == []
        finally:
            self._cleanup(result)

    def test_rejects_an_empty_paste(self):
        with pytest.raises(ValueError, match="No symbols"):
            ms.add_items("etfs", "  ,  ")

    def test_caps_a_runaway_paste(self):
        symbols = ",".join(f"SYM{i}" for i in range(ms.MAX_BULK_SYMBOLS + 20))
        result = ms.add_items("etfs", symbols)
        try:
            assert len(result["added"]) + len(result["skipped"]) == ms.MAX_BULK_SYMBOLS
        finally:
            self._cleanup(result)


class TestWatchlistBlock:
    """The watchlist is a block that reads the watchlist table, so Home and
    Research show one list rather than two that drift apart."""

    def _clear(self):
        for item in ms.list_block(ms.WATCHLIST_BLOCK):
            ms.remove_item(ms.WATCHLIST_BLOCK, item["id"])

    @pytest.fixture(autouse=True)
    def empty_watchlist(self):
        self._clear()
        yield
        self._clear()

    def test_is_not_one_of_the_markets_boards(self):
        assert ms.WATCHLIST_BLOCK not in ms.MARKET_BLOCKS
        assert ms.WATCHLIST_BLOCK not in [b["id"] for b in ms.list_blocks()]

    def test_has_no_seeds_of_its_own(self):
        assert ms.list_block(ms.WATCHLIST_BLOCK) == []

    def test_add_lands_in_the_watchlist_table(self):
        ms.add_item(ms.WATCHLIST_BLOCK, "nvda")
        with sql.connection() as conn:
            rows = conn.execute("SELECT symbol FROM watchlist").fetchall()
        assert [r["symbol"] for r in rows] == ["NVDA"]

    def test_a_symbol_added_to_the_table_shows_up_in_the_block(self):
        """The direction Research writes in."""
        with sql.connection() as conn:
            conn.execute("INSERT INTO watchlist (symbol) VALUES ('TSLA')")
        assert [i["symbol"] for i in ms.list_block(ms.WATCHLIST_BLOCK)] == ["TSLA"]

    def test_rejects_duplicates(self):
        ms.add_item(ms.WATCHLIST_BLOCK, "AAPL")
        with pytest.raises(ValueError, match="already in Watchlist"):
            ms.add_item(ms.WATCHLIST_BLOCK, "aapl")

    def test_remove_takes_it_out_of_the_table(self):
        item = ms.add_item(ms.WATCHLIST_BLOCK, "META")
        assert ms.remove_item(ms.WATCHLIST_BLOCK, item["id"]) is True
        assert ms.list_block(ms.WATCHLIST_BLOCK) == []
        assert ms.remove_item(ms.WATCHLIST_BLOCK, item["id"]) is False

    def test_rows_fall_back_to_the_symbol_for_a_label(self, monkeypatch):
        monkeypatch.setattr(ms, "quote_symbols", lambda syms: {})
        ms.add_item(ms.WATCHLIST_BLOCK, "AMZN")
        block = ms.get_board([ms.WATCHLIST_BLOCK])["blocks"][0]
        assert block["title"] == "Watchlist"
        assert block["rows"][0]["label"] == "AMZN"


class TestEarningsBlock:
    """The results calendar's own list. It starts as a copy of the watchlist
    and is independent of it from then on."""

    def _reset(self):
        with sql.connection() as conn:
            conn.execute(
                "DELETE FROM market_block_items WHERE block = ?", (ms.EARNINGS_BLOCK,)
            )
            conn.execute(
                "DELETE FROM market_block_seeds WHERE block = ?", (ms.EARNINGS_BLOCK,)
            )
            conn.execute("DELETE FROM watchlist")

    @pytest.fixture(autouse=True)
    def blank(self):
        self._reset()
        yield
        self._reset()

    def test_is_not_one_of_the_markets_boards(self):
        assert ms.EARNINGS_BLOCK not in ms.MARKET_BLOCKS
        assert ms.EARNINGS_BLOCK not in [b["id"] for b in ms.list_blocks()]

    def test_starts_as_a_copy_of_the_watchlist(self):
        with sql.connection() as conn:
            conn.executemany(
                "INSERT INTO watchlist (symbol) VALUES (?)", [("AAPL",), ("MSFT",)]
            )
        assert ms.seed_earnings_from_watchlist() == 2
        assert [i["symbol"] for i in ms.list_block(ms.EARNINGS_BLOCK)] == [
            "AAPL",
            "MSFT",
        ]

    def test_the_copy_happens_once(self):
        """Restart must not undo an edit. Without the marker an emptied list is
        indistinguishable from one that has never been filled."""
        with sql.connection() as conn:
            conn.execute("INSERT INTO watchlist (symbol) VALUES ('AAPL')")
        ms.seed_earnings_from_watchlist()

        for item in ms.list_block(ms.EARNINGS_BLOCK):
            ms.remove_item(ms.EARNINGS_BLOCK, item["id"])
        assert ms.seed_earnings_from_watchlist() == 0
        assert ms.list_block(ms.EARNINGS_BLOCK) == []

    def test_later_watchlist_edits_do_not_reach_it(self):
        ms.seed_earnings_from_watchlist()
        ms.add_item(ms.WATCHLIST_BLOCK, "TSLA")
        assert ms.list_block(ms.EARNINGS_BLOCK) == []

    def test_tracks_names_the_watchlist_does_not(self):
        item = ms.add_item(ms.EARNINGS_BLOCK, "nvda")
        assert item["symbol"] == "NVDA"
        assert [i["symbol"] for i in ms.list_block(ms.EARNINGS_BLOCK)] == ["NVDA"]
        assert ms.list_block(ms.WATCHLIST_BLOCK) == []

        assert ms.remove_item(ms.EARNINGS_BLOCK, item["id"]) is True
        assert ms.list_block(ms.EARNINGS_BLOCK) == []


# ---------- Board shaping ----------

def _frame(closes, highs=None, lows=None):
    idx = pd.date_range("2026-01-01", periods=len(closes), freq="D")
    return pd.DataFrame(
        {
            "Open": closes,
            "High": highs or [c * 1.01 for c in closes],
            "Low": lows or [c * 0.99 for c in closes],
            "Close": closes,
            "Volume": [1000] * len(closes),
        },
        index=idx,
    )


class TestRowShaping:
    def test_change_is_measured_from_the_previous_close(self):
        row = ms._row_from_frame(_frame([100.0, 110.0]))
        assert row["last"] == 110.0
        assert row["previous_close"] == 100.0
        assert row["change"] == pytest.approx(10.0)
        assert row["change_pct"] == pytest.approx(10.0)

    def test_single_bar_has_no_change(self):
        row = ms._row_from_frame(_frame([100.0]))
        assert row["last"] == 100.0
        assert row["change"] is None and row["change_pct"] is None

    def test_day_range_comes_from_the_latest_bar(self):
        row = ms._row_from_frame(_frame([100.0, 110.0], highs=[101, 115], lows=[99, 105]))
        assert row["high"] == 115 and row["low"] == 105

    def test_trailing_nans_are_ignored(self):
        """Yahoo pads the frame for markets that have not opened yet."""
        f = _frame([100.0, 110.0, float("nan")])
        row = ms._row_from_frame(f)
        assert row["last"] == 110.0
        assert row["previous_close"] == 100.0

    def test_empty_and_missing_frames_are_a_miss(self):
        assert ms._row_from_frame(None) is None
        assert ms._row_from_frame(pd.DataFrame()) is None


class TestFrameExtraction:
    def test_reads_group_by_ticker_layout(self):
        wide = pd.concat({"AAPL": _frame([1.0, 2.0]), "MSFT": _frame([3.0, 4.0])}, axis=1)
        assert ms._frame_for(wide, "AAPL")["Close"].iloc[-1] == 2.0

    def test_reads_group_by_column_layout(self):
        wide = pd.concat({"AAPL": _frame([1.0, 2.0]), "MSFT": _frame([3.0, 4.0])}, axis=1)
        flipped = wide.swaplevel(axis=1).sort_index(axis=1)
        assert ms._frame_for(flipped, "MSFT")["Close"].iloc[-1] == 4.0

    def test_unknown_symbol_is_a_miss(self):
        wide = pd.concat({"AAPL": _frame([1.0, 2.0])}, axis=1)
        assert ms._frame_for(wide, "TSLA") is None


class TestBoard:
    def test_attaches_quotes_and_currencies(self, monkeypatch):
        monkeypatch.setattr(
            ms, "quote_symbols",
            lambda syms: {"^NSEI": {"last": 24000.0, "change": 100.0, "change_pct": 0.42}},
        )
        board = ms.get_board(["indices"])
        rows = {r["symbol"]: r for r in board["blocks"][0]["rows"]}

        assert rows["^NSEI"]["last"] == 24000.0
        assert rows["^NSEI"]["currency"] == "INR"
        # A symbol the download did not return still gets a row, just an empty one.
        assert rows["^GSPC"]["last"] is None
        assert rows["^GSPC"]["currency"] == "USD"
        assert board["as_of"]

    def test_labels_fall_back_to_the_symbol(self, monkeypatch):
        monkeypatch.setattr(ms, "quote_symbols", lambda syms: {})
        item = ms.add_item("crypto", "AVAX-USD")
        try:
            board = ms.get_board(["crypto"])
            row = next(r for r in board["blocks"][0]["rows"] if r["symbol"] == "AVAX-USD")
            assert row["label"] == "AVAX-USD"
        finally:
            ms.remove_item("crypto", item["id"])

    def test_rejects_an_oversized_request(self):
        with pytest.raises(ValueError, match="too many symbols"):
            ms.quote_symbols([f"SYM{i}" for i in range(ms.MAX_BOARD_SYMBOLS + 1)])

    def test_empty_request_skips_the_download(self, monkeypatch):
        monkeypatch.setattr(ms, "_download", lambda syms: pytest.fail("should not fetch"))
        assert ms.quote_symbols([]) == {}


# ---------- Movers ----------

def _quote(symbol, pct, price=100.0):
    return {
        "symbol": symbol,
        "shortName": symbol,
        "regularMarketPrice": price,
        "regularMarketChange": 1.0,
        "regularMarketChangePercent": pct,
        "regularMarketVolume": 1000,
        "marketCap": 1e10,
        "currency": "USD",
        "fullExchangeName": "NMS",
    }


class TestMovers:
    def test_every_index_has_a_region(self):
        for index, cfg in ms.MOVER_REGIONS.items():
            assert index.startswith("^") or "." in index
            assert len(cfg.region) == 2
            assert cfg.min_cap > 0

    def test_coverage_carries_labels_from_the_seed_list(self):
        coverage = {c["symbol"]: c for c in ms.mover_indices()}
        assert coverage["^GSPC"]["label"] == "S&P 500"
        assert coverage["^GSPC"]["region"] == "us"

    def test_indian_floors_are_set_in_rupees(self):
        """Cap floors are in local currency; a USD-sized floor would let every
        BSE microcap on its circuit limit through."""
        assert ms.MOVER_REGIONS["^NSEI"].min_cap >= 1e10
        assert ms.MOVER_REGIONS["^NSEI"].exchanges == ("NSI",)

    def test_unknown_index_is_rejected(self):
        with pytest.raises(ValueError, match="No movers coverage"):
            ms.get_movers("^FAKE")

    def test_drops_implausible_percentages(self, monkeypatch):
        monkeypatch.setattr(
            ms.yf, "screen",
            lambda *a, **k: {"quotes": [
                _quote("GOOD", 12.5),
                _quote("GHOST", 44900.0),      # stale cross-listing
                _quote("NOPRICE", 8.0, None),  # nothing to show
            ]},
        )
        rows = ms._screen(ms.MOVER_REGIONS["^GSPC"], gainers=True, limit=10)
        assert [r["symbol"] for r in rows] == ["GOOD"]
        assert rows[0]["change_pct"] == 12.5

    def test_respects_the_limit(self, monkeypatch):
        monkeypatch.setattr(
            ms.yf, "screen",
            lambda *a, **k: {"quotes": [_quote(f"S{i}", 5.0) for i in range(30)]},
        )
        assert len(ms._screen(ms.MOVER_REGIONS["^GSPC"], gainers=True, limit=5)) == 5

    def test_a_broken_screener_degrades_to_empty(self, monkeypatch):
        def boom(*a, **k):
            raise RuntimeError("Yahoo said no")

        monkeypatch.setattr(ms.yf, "screen", boom)
        out = ms.get_movers("^BSESN", limit=3)
        assert out == {"index": "^BSESN", "region": "in", "gainers": [], "losers": []}
