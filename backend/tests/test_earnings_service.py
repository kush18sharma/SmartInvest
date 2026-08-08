"""Next-earnings resolution: which source wins, and what timezone it lands in.

No network. A fake Ticker stands in for yfinance so each source can be made to
disagree on purpose, which is the case the real feed presents constantly.
"""
from __future__ import annotations

from datetime import date, datetime, timedelta, timezone

import pandas as pd
import pytest

from app.db import sqlite as sql
from app.db.markets_schema import ensure_markets_tables
from app.services import earnings_service as es
from app.services import markets_service as ms
from app.utils.cache import get_cache


@pytest.fixture(autouse=True)
def clean_cache():
    """Rows are cached for six hours, which would leak between tests."""
    for sym in ("AAPL", "MSFT", "RELIANCE.NS", "NODATE"):
        get_cache().invalidate(f"earnings:{es.CACHE_VERSION}:{sym}")
    yield


def _future(days: int, hour: int = 16) -> pd.Timestamp:
    when = datetime.now(timezone.utc) + timedelta(days=days)
    return pd.Timestamp(when.replace(hour=hour, minute=0, second=0, microsecond=0))


class FakeTicker:
    """Only what the service reaches for."""

    def __init__(self, *, dates=None, info=None, calendar=None, dates_raises=False):
        self._dates = dates
        self.info = info or {}
        self.calendar = calendar
        self._dates_raises = dates_raises

    def get_earnings_dates(self, limit=12):
        if self._dates_raises:
            raise RuntimeError("no earnings table")
        return self._dates


def _dates_frame(rows: list[tuple[pd.Timestamp, float | None]], tz="America/New_York"):
    # Normalise through UTC: the rows are deliberately a mix of zones, which a
    # DatetimeIndex will not accept directly.
    index = pd.to_datetime([r[0] for r in rows], utc=True).tz_convert(tz)
    return pd.DataFrame({"EPS Estimate": [r[1] for r in rows]}, index=index)


def _install(monkeypatch, ticker: FakeTicker):
    monkeypatch.setattr(es.yf, "Ticker", lambda symbol: ticker)


class TestSourcePrecedence:
    def test_prefers_the_timestamped_row_over_the_bare_calendar_date(self, monkeypatch):
        """The bug this replaced: `calendar` reports the UTC day, so a 16:00 ET
        announcement on the 29th shows up as the 30th."""
        stamp = pd.Timestamp("2027-10-29 16:00", tz="America/New_York")
        _install(monkeypatch, FakeTicker(
            dates=_dates_frame([(stamp, 1.98), (pd.Timestamp("2025-01-01", tz="UTC"), 1.0)]),
            info={"exchangeTimezoneName": "America/New_York", "shortName": "Apple Inc."},
            calendar={"Earnings Date": [date(2027, 10, 30)]},
        ))
        row = es.next_earnings("AAPL")
        assert row["local_date"] == "2027-10-29"
        assert row["local_time"] == "16:00"
        assert row["eps_estimate"] == pytest.approx(1.98)

    def test_falls_back_to_the_info_timestamp(self, monkeypatch):
        when = datetime.now(timezone.utc) + timedelta(days=20)
        _install(monkeypatch, FakeTicker(
            dates_raises=True,
            info={
                "earningsTimestampStart": int(when.timestamp()),
                "exchangeTimezoneName": "America/New_York",
            },
        ))
        row = es.next_earnings("MSFT")
        assert row["earnings_at"] is not None
        assert row["local_time"] is not None

    def test_falls_back_to_a_date_only_calendar_last(self, monkeypatch):
        _install(monkeypatch, FakeTicker(
            dates_raises=True,
            info={"exchangeTimezoneName": "America/New_York"},
            calendar={"Earnings Date": [date(2027, 3, 4)], "Revenue Average": 5.0},
        ))
        row = es.next_earnings("MSFT")
        assert row["local_date"] == "2027-03-04"
        # Nothing is invented: an unknown time stays unknown.
        assert row["local_time"] is None
        assert row["earnings_at"] is None
        assert row["revenue_estimate"] == pytest.approx(5.0)

    def test_a_ticker_with_nothing_known_yields_an_empty_row(self, monkeypatch):
        _install(monkeypatch, FakeTicker(dates_raises=True))
        row = es.next_earnings("NODATE")
        assert row["local_date"] is None
        assert row["symbol"] == "NODATE"

    def test_upstream_blowing_up_is_a_miss_not_a_crash(self, monkeypatch):
        def boom(symbol):
            raise RuntimeError("Yahoo said no")

        monkeypatch.setattr(es.yf, "Ticker", boom)
        assert es.next_earnings("AAPL")["local_date"] is None


class TestTimezone:
    def test_renders_in_the_exchange_timezone_not_the_readers(self, monkeypatch):
        """Reliance reports at 15:30 IST. Yahoo hands that over as 06:00 ET, and
        showing the reader 06:00 would be arithmetic rather than information."""
        stamp = pd.Timestamp("2027-10-16 06:00", tz="America/New_York")
        _install(monkeypatch, FakeTicker(
            dates=_dates_frame([(stamp, 16.34)]),
            info={"exchangeTimezoneName": "Asia/Kolkata"},
        ))
        row = es.next_earnings("RELIANCE.NS")
        assert row["local_date"] == "2027-10-16"
        assert row["local_time"] == "15:30"
        assert row["tz_abbrev"] == "IST"

    def test_an_unknown_timezone_degrades_to_utc(self, monkeypatch):
        stamp = pd.Timestamp("2027-10-16 06:00", tz="UTC")
        _install(monkeypatch, FakeTicker(
            dates=_dates_frame([(stamp, None)], tz="UTC"),
            info={"exchangeTimezoneName": "Mars/Olympus_Mons"},
        ))
        assert es.next_earnings("AAPL")["local_time"] == "06:00"


class TestPastEventsAreSkipped:
    def test_ignores_quarters_already_reported(self, monkeypatch):
        soon = _future(30)
        _install(monkeypatch, FakeTicker(
            dates=_dates_frame([
                (soon, 2.0),
                (pd.Timestamp(datetime.now(timezone.utc) - timedelta(days=60)), 1.0),
            ]),
            info={"exchangeTimezoneName": "UTC"},
        ))
        row = es.next_earnings("AAPL")
        assert row["local_date"] == soon.tz_convert("UTC").date().isoformat()
        assert row["eps_estimate"] == pytest.approx(2.0)

    def test_takes_the_soonest_of_several_future_rows(self, monkeypatch):
        near, far = _future(10), _future(100)
        _install(monkeypatch, FakeTicker(
            dates=_dates_frame([(far, 3.0), (near, 2.0)]),
            info={"exchangeTimezoneName": "UTC"},
        ))
        assert es.next_earnings("AAPL")["eps_estimate"] == pytest.approx(2.0)


class TestCalendar:
    @pytest.fixture(autouse=True)
    def tracked(self):
        """Two names on the calendar's own list — not the watchlist, which it
        no longer reads."""
        ensure_markets_tables()
        clear = ("DELETE FROM market_block_items WHERE block = ?", (ms.EARNINGS_BLOCK,))
        with sql.connection() as conn:
            conn.execute(*clear)
            conn.executemany(
                "INSERT INTO market_block_items (block, symbol, label, sort_order) "
                "VALUES (?, ?, ?, ?)",
                [(ms.EARNINGS_BLOCK, s, s, i) for i, s in enumerate(("AAPL", "MSFT"))],
            )
        yield
        with sql.connection() as conn:
            conn.execute(*clear)

    def test_ignores_the_watchlist(self, monkeypatch):
        """The two lists diverge after the split, so a watchlist-only name is
        not on the calendar."""
        monkeypatch.setattr(es, "next_earnings", lambda s: es._empty(s))
        with sql.connection() as conn:
            conn.execute("INSERT INTO watchlist (symbol) VALUES ('TSLA')")
        try:
            out = es.get_calendar(30)
            everything = out["items"] + out["others"]
            assert {r["symbol"] for r in everything} == {"AAPL", "MSFT"}
        finally:
            with sql.connection() as conn:
                conn.execute("DELETE FROM watchlist WHERE symbol = 'TSLA'")

    def test_reports_the_list_size_even_when_no_dates_are_known(self, monkeypatch):
        """An empty calendar because nothing reports soon reads very
        differently from an empty one because nothing is tracked."""
        monkeypatch.setattr(es, "next_earnings", lambda s: es._empty(s))
        out = es.get_calendar(30)
        assert out["items"] == []
        assert out["tracked"] == 2
        # Undated names stay visible, or they could never be removed.
        assert [r["symbol"] for r in out["others"]] == ["AAPL", "MSFT"]

    def test_every_row_carries_its_list_id(self, monkeypatch):
        monkeypatch.setattr(es, "next_earnings", lambda s: es._empty(s))
        ids = {r["symbol"]: r["id"] for r in es.get_calendar(30)["others"]}
        listed = {i["symbol"]: i["id"] for i in ms.list_block(ms.EARNINGS_BLOCK)}
        assert ids == listed

    def test_anything_outside_the_window_moves_to_others(self, monkeypatch):
        far = (date.today() + timedelta(days=200)).isoformat()
        near = (date.today() + timedelta(days=5)).isoformat()
        rows = {"AAPL": near, "MSFT": far}
        monkeypatch.setattr(
            es, "next_earnings", lambda s: {**es._empty(s), "local_date": rows[s]}
        )
        out = es.get_calendar(30)
        assert [i["symbol"] for i in out["items"]] == ["AAPL"]
        assert out["items"][0]["days_until"] == 5
        # Still tracked, still removable, and it keeps its date.
        assert [i["symbol"] for i in out["others"]] == ["MSFT"]
        assert out["others"][0]["days_until"] == 200

    def test_a_date_already_past_reads_as_no_date(self, monkeypatch):
        """Upstream sometimes leaves a reported quarter as the "next" one.
        Counting down to it in negative days would be worse than saying
        nothing."""
        stale = (date.today() - timedelta(days=4)).isoformat()
        monkeypatch.setattr(
            es, "next_earnings", lambda s: {**es._empty(s), "local_date": stale}
        )
        out = es.get_calendar(30)
        assert out["items"] == []
        assert all(r["days_until"] is None for r in out["others"])

    def test_sorted_by_when_they_report(self, monkeypatch):
        rows = {
            "AAPL": (date.today() + timedelta(days=9)).isoformat(),
            "MSFT": (date.today() + timedelta(days=2)).isoformat(),
        }
        monkeypatch.setattr(
            es, "next_earnings", lambda s: {**es._empty(s), "local_date": rows[s]}
        )
        assert [i["symbol"] for i in es.get_calendar(30)["items"]] == ["MSFT", "AAPL"]

    def test_rejects_an_absurd_window(self):
        with pytest.raises(ValueError):
            es.get_calendar(0)
        with pytest.raises(ValueError):
            es.get_calendar(9999)
