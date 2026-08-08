"""Paper broker: charges, order lifecycle, the resting-order fill engine.

No network. Quotes and 5-minute bars are monkeypatched, because what is being
tested is the broker's arithmetic and its rules, not Yahoo.
"""
from __future__ import annotations

import time

import pytest

from app.db import sqlite as sql
from app.services import paper_service as pps
from app.services import portfolio_service as ps


@pytest.fixture(autouse=True)
def clean_account():
    pps.ensure_paper_tables()
    with sql.connection() as conn:
        conn.execute("DELETE FROM paper_fills")
        conn.execute("DELETE FROM paper_orders")
        conn.execute("DELETE FROM paper_funds")
        conn.execute("DELETE FROM transactions")
    yield


@pytest.fixture
def price(monkeypatch):
    """Pin the delayed last price. Returns a setter so a test can move it."""
    state = {"last": 100.0}
    monkeypatch.setattr(pps, "_last_price", lambda _sym: state["last"])
    return state


def _bar(high, low, close, when=None):
    return {
        "time": int(when if when is not None else time.time() + 60),
        "open": close,
        "high": high,
        "low": low,
        "close": close,
        "volume": 1000,
    }


def _bars(monkeypatch, series):
    monkeypatch.setattr(pps.yfs, "get_history", lambda *a, **k: series)


# ---------- Charges ----------

class TestCharges:
    def test_intraday_brokerage_is_three_basis_points(self):
        c = pps.charges("RELIANCE.NS", "BUY", "MIS", 100, 100)
        assert c["brokerage"] == 3.0          # 0.03% of 10,000
        assert c["stt"] == 0.0                # intraday STT is sell-side only
        assert c["stamp"] == 0.3              # 0.003% on the buy
        assert c["exchange"] == 0.3
        assert c["sebi"] == 0.01
        assert c["gst"] == 0.6                # 18% of brokerage + exchange + SEBI
        assert c["total"] == pytest.approx(4.21)
        assert c["currency"] == "INR"

    def test_intraday_sell_pays_stt(self):
        c = pps.charges("RELIANCE.NS", "SELL", "MIS", 100, 100)
        assert c["stt"] == 2.5                # 0.025% of 10,000
        assert c["stamp"] == 0.0              # stamp duty is buy-side only
        assert c["total"] == pytest.approx(6.41)

    def test_brokerage_is_capped_per_order(self):
        c = pps.charges("RELIANCE.NS", "BUY", "MIS", 1000, 1000)
        assert c["brokerage"] == 20.0         # 0.03% would be 300

    def test_delivery_is_brokerage_free_but_stt_heavy(self):
        c = pps.charges("RELIANCE.NS", "BUY", "CNC", 100, 100)
        assert c["brokerage"] == 0.0
        assert c["stt"] == 10.0               # 0.1%, both sides
        assert c["stamp"] == 1.5              # 0.015% on the buy
        assert c["total"] == pytest.approx(11.87)

    def test_delivery_sell_also_pays_stt(self):
        c = pps.charges("RELIANCE.NS", "SELL", "CNC", 100, 100)
        assert c["stt"] == 10.0
        assert c["stamp"] == 0.0

    def test_us_trades_are_commission_free(self):
        c = pps.charges("AAPL", "BUY", "CNC", 200, 50)
        assert c["total"] == 0.0
        assert c["turnover"] == 10_000.0
        assert c["currency"] == "USD"


# ---------- Placement ----------

class TestPlacement:
    def test_market_order_fills_at_the_last_price(self, price):
        order = pps.place_order("AAPL", "BUY", "CNC", "MKT", 10)
        assert order["status"] == "FILLED"
        assert order["avg_fill_price"] == 100.0
        assert order["filled_qty"] == 10

        trades = pps.list_trades()
        assert len(trades) == 1
        assert trades[0]["fill_basis"] == "LAST"

    def test_marketable_limit_fills_immediately_at_the_better_price(self, price):
        # Bidding 105 when the tape says 100 buys at 100, not at 105.
        order = pps.place_order("AAPL", "BUY", "CNC", "LMT", 10, limit_price=105)
        assert order["status"] == "FILLED"
        assert order["avg_fill_price"] == 100.0

    def test_away_from_the_market_limit_rests(self, price):
        order = pps.place_order("AAPL", "BUY", "CNC", "LMT", 10, limit_price=90)
        assert order["status"] == "OPEN"
        assert pps.list_trades() == []

    def test_market_order_without_a_price_is_rejected_not_guessed(self, monkeypatch):
        monkeypatch.setattr(pps, "_last_price", lambda _sym: None)
        order = pps.place_order("AAPL", "BUY", "CNC", "MKT", 10)
        assert order["status"] == "REJECTED"
        assert "No price" in order["reject_reason"]
        assert pps.list_trades() == []

    def test_an_index_cannot_be_traded(self, price):
        with pytest.raises(ValueError, match="index"):
            pps.place_order("^NSEI", "BUY", "MIS", "MKT", 1)

    def test_order_type_needs_its_prices(self, price):
        with pytest.raises(ValueError, match="limit price"):
            pps.place_order("AAPL", "BUY", "CNC", "LMT", 1)
        with pytest.raises(ValueError, match="trigger price"):
            pps.place_order("AAPL", "BUY", "CNC", "SLM", 1)

    def test_buying_more_than_the_cash_is_rejected(self, price):
        with pytest.raises(ValueError, match="Insufficient USD funds"):
            pps.place_order("AAPL", "BUY", "CNC", "MKT", 5000)  # 500k of a 100k account

    def test_resting_orders_reserve_their_cash(self, price):
        # 900 shares at 100 is 90k of a 100k account; a second one cannot fit
        # even though nothing has filled yet.
        pps.place_order("AAPL", "BUY", "CNC", "LMT", 900, limit_price=100)
        with pytest.raises(ValueError, match="Insufficient"):
            pps.place_order("AAPL", "BUY", "CNC", "LMT", 900, limit_price=100)

    def test_delivery_cannot_be_sold_short(self, price):
        with pytest.raises(ValueError, match="Delivery sell needs"):
            pps.place_order("AAPL", "SELL", "CNC", "MKT", 10)

    def test_intraday_can_be_sold_short(self, price):
        order = pps.place_order("AAPL", "SELL", "MIS", "MKT", 10)
        assert order["status"] == "FILLED"
        pos = pps.get_positions()[0]
        assert pos["quantity"] == -10
        assert pos["product"] == "MIS"

    def test_a_short_still_has_to_be_funded(self, price):
        with pytest.raises(ValueError, match="Insufficient"):
            pps.place_order("AAPL", "SELL", "MIS", "MKT", 5000)


# ---------- Positions and cash ----------

class TestPositionsAndCash:
    def test_products_are_held_separately(self, price):
        pps.place_order("AAPL", "BUY", "CNC", "MKT", 5)
        pps.place_order("AAPL", "BUY", "MIS", "MKT", 3)
        held = {(p["symbol"], p["product"]): p["quantity"] for p in pps.get_positions()}
        assert held == {("AAPL", "CNC"): 5, ("AAPL", "MIS"): 3}

    def test_average_price_blends_across_fills(self, price):
        pps.place_order("AAPL", "BUY", "CNC", "MKT", 10)
        price["last"] = 120.0
        pps.place_order("AAPL", "BUY", "CNC", "MKT", 10)
        pos = pps.get_positions()[0]
        assert pos["avg_price"] == pytest.approx(110.0)
        assert pos["unrealized"] == pytest.approx(200.0)  # 20 × (120 − 110)

    def test_a_closed_round_trip_returns_the_cash_plus_the_profit(self, price):
        start = pps.get_account()["wallets"]
        assert start == []  # nothing opened until the first order

        pps.place_order("AAPL", "BUY", "CNC", "MKT", 10)   # −1,000
        price["last"] = 110.0
        pps.place_order("AAPL", "SELL", "CNC", "MKT", 10)  # +1,100

        wallet = pps.get_account()["wallets"][0]
        assert wallet["cash"] == pytest.approx(wallet["starting_cash"] + 100)
        assert wallet["pnl"] == pytest.approx(100)

    def test_a_flat_round_trip_costs_exactly_the_charges(self, price):
        pps.place_order("RELIANCE.NS", "BUY", "MIS", "MKT", 100)
        pps.place_order("RELIANCE.NS", "SELL", "MIS", "MKT", 100)
        wallet = pps.get_account()["wallets"][0]
        assert wallet["currency"] == "INR"
        # 4.21 buying + 6.41 selling, and nothing else.
        assert wallet["starting_cash"] - wallet["cash"] == pytest.approx(10.62)

    def test_a_closed_position_keeps_its_realized_pnl_on_screen(self, price):
        pps.place_order("AAPL", "BUY", "MIS", "MKT", 10)
        price["last"] = 105.0
        pps.place_order("AAPL", "SELL", "MIS", "MKT", 10)
        pos = pps.get_positions()[0]
        assert pos["quantity"] == 0
        assert pos["realized"] == pytest.approx(50.0)

    def test_stats_count_closed_quantity(self, price):
        pps.place_order("AAPL", "BUY", "MIS", "MKT", 10)
        price["last"] = 105.0
        pps.place_order("AAPL", "SELL", "MIS", "MKT", 10)
        price["last"] = 200.0
        pps.place_order("MSFT", "BUY", "MIS", "MKT", 5)
        price["last"] = 190.0
        pps.place_order("MSFT", "SELL", "MIS", "MKT", 5)

        stats = pps.get_stats()
        assert stats["trades"] == 2
        assert stats["wins"] == 1 and stats["losses"] == 1
        assert stats["win_rate"] == pytest.approx(50.0)
        assert stats["by_currency"]["USD"]["realized"] == pytest.approx(0.0)


# ---------- The fill engine ----------

class TestFillEngine:
    def test_a_limit_fills_when_the_bar_low_touches_it(self, price, monkeypatch):
        pps.place_order("AAPL", "BUY", "CNC", "LMT", 10, limit_price=90)
        _bars(monkeypatch, [_bar(high=101, low=89, close=95)])

        result = pps.evaluate_open_orders()
        assert result["checked"] == 1
        assert len(result["filled"]) == 1
        # Filled at the limit: the bar proves 90 traded, not how far past it went.
        assert result["filled"][0]["price"] == 90
        assert result["filled"][0]["fill_basis"] == "BAR_5M"
        assert pps.list_orders(status="OPEN") == []

    def test_a_limit_that_was_never_touched_stays_open(self, price, monkeypatch):
        pps.place_order("AAPL", "BUY", "CNC", "LMT", 10, limit_price=90)
        _bars(monkeypatch, [_bar(high=101, low=95, close=98)])

        assert pps.evaluate_open_orders()["filled"] == []
        assert len(pps.list_orders(status="OPEN")) == 1

    def test_a_sell_limit_needs_the_bar_high(self, price, monkeypatch):
        pps.place_order("AAPL", "BUY", "CNC", "MKT", 10)
        pps.place_order("AAPL", "SELL", "CNC", "LMT", 10, limit_price=110)
        _bars(monkeypatch, [_bar(high=112, low=99, close=108)])

        filled = pps.evaluate_open_orders()["filled"]
        assert [f["price"] for f in filled] == [110]

    def test_bars_from_before_the_order_do_not_fill_it(self, price, monkeypatch):
        pps.place_order("AAPL", "BUY", "CNC", "LMT", 10, limit_price=90)
        _bars(monkeypatch, [_bar(high=95, low=80, close=85, when=time.time() - 3600)])

        assert pps.evaluate_open_orders()["filled"] == []

    def test_a_buy_stop_triggers_above_the_market(self, price, monkeypatch):
        pps.place_order("AAPL", "BUY", "MIS", "SLM", 10, trigger_price=110)
        _bars(monkeypatch, [_bar(high=111, low=99, close=109)])

        filled = pps.evaluate_open_orders()["filled"]
        # Stop-market takes the bar close once the trigger is through.
        assert [f["price"] for f in filled] == [109]

    def test_a_sell_stop_triggers_below_the_market(self, price, monkeypatch):
        pps.place_order("AAPL", "BUY", "CNC", "MKT", 10)
        pps.place_order("AAPL", "SELL", "CNC", "SLM", 10, trigger_price=95)
        _bars(monkeypatch, [_bar(high=101, low=94, close=96)])

        assert [f["price"] for f in pps.evaluate_open_orders()["filled"]] == [96]

    def test_a_stop_limit_needs_both_the_trigger_and_the_limit(
        self, price, monkeypatch
    ):
        pps.place_order(
            "AAPL", "BUY", "MIS", "SL", 10, limit_price=112, trigger_price=110
        )
        # Triggered, but the bar never traded down to the limit.
        _bars(monkeypatch, [_bar(high=118, low=114, close=117)])
        assert pps.evaluate_open_orders()["filled"] == []

        _bars(monkeypatch, [_bar(high=118, low=111, close=117)])
        assert [f["price"] for f in pps.evaluate_open_orders()["filled"]] == [112]

    def test_missing_bars_leave_the_order_alone(self, price, monkeypatch):
        pps.place_order("AAPL", "BUY", "CNC", "LMT", 10, limit_price=90)

        def boom(*a, **k):
            raise RuntimeError("Yahoo said no")

        monkeypatch.setattr(pps.yfs, "get_history", boom)
        assert pps.evaluate_open_orders()["filled"] == []
        assert len(pps.list_orders(status="OPEN")) == 1


# ---------- Cancel, square off, reset ----------

class TestLifecycle:
    def test_cancelling_a_resting_order(self, price):
        order = pps.place_order("AAPL", "BUY", "CNC", "LMT", 10, limit_price=90)
        assert pps.cancel_order(order["id"])["status"] == "CANCELLED"
        with pytest.raises(ValueError, match="already cancelled"):
            pps.cancel_order(order["id"])

    def test_cancelling_an_unknown_order_is_a_miss(self):
        assert pps.cancel_order(999_999) is None

    def test_square_off_flattens_both_directions(self, price):
        pps.place_order("AAPL", "BUY", "CNC", "MKT", 10)
        pps.place_order("MSFT", "SELL", "MIS", "MKT", 4)

        result = pps.square_off_all()
        assert result["squared_off"] == 2
        assert all(abs(p["quantity"]) < 1e-9 for p in pps.get_positions())

    def test_square_off_can_target_one_product(self, price):
        pps.place_order("AAPL", "BUY", "CNC", "MKT", 10)
        pps.place_order("AAPL", "BUY", "MIS", "MKT", 4)

        pps.square_off_all("MIS")
        held = {(p["symbol"], p["product"]): p["quantity"] for p in pps.get_positions()}
        # Flat and P&L-free, so the intraday row drops off the screen entirely.
        assert held.get(("AAPL", "MIS"), 0) == 0
        assert held[("AAPL", "CNC")] == 10

    def test_reset_restores_the_opening_balance(self, price):
        pps.place_order("AAPL", "BUY", "CNC", "MKT", 10)
        pps.place_order("AAPL", "BUY", "CNC", "LMT", 10, limit_price=50)

        pps.reset_account()
        wallet = pps.get_account()["wallets"][0]
        assert wallet["cash"] == wallet["starting_cash"]
        assert pps.list_orders() == []
        assert pps.get_positions() == []


# ---------- Mirroring into the portfolio ledger ----------

class TestLedgerMirror:
    def test_a_fill_writes_a_paper_transaction(self, price):
        pps.place_order("AAPL", "BUY", "CNC", "MKT", 10)

        txs = ps.list_transactions()
        assert len(txs) == 1
        assert txs[0]["source"] == "PAPER"
        assert txs[0]["symbol"] == "AAPL"
        assert txs[0]["quantity"] == 10
        assert pps.list_trades()[0]["tx_id"] == txs[0]["id"]

    def test_the_portfolio_picks_the_position_up(self, price, monkeypatch):
        monkeypatch.setattr(ps.yfs, "get_quote", lambda _s: {"last": 120.0})
        pps.place_order("AAPL", "BUY", "CNC", "MKT", 10)

        positions = ps.get_positions()
        assert [p["symbol"] for p in positions] == ["AAPL"]
        assert positions[0]["quantity"] == 10

    def test_a_short_is_not_mirrored_but_its_long_leg_is(self, price):
        """The portfolio ledger is long-only. Mirroring a short verbatim would
        book the proceeds as a gain and leave a phantom lot on the cover."""
        pps.place_order("AAPL", "SELL", "MIS", "MKT", 10)
        assert ps.list_transactions() == []

        price["last"] = 95.0
        pps.place_order("AAPL", "BUY", "MIS", "MKT", 10)
        assert ps.list_transactions() == []
        # The paper account still knows exactly what happened.
        assert pps.get_positions()[0]["realized"] == pytest.approx(50.0)

    def test_a_sell_that_crosses_into_a_short_mirrors_only_the_long_part(self, price):
        pps.place_order("AAPL", "BUY", "MIS", "MKT", 10)
        pps.place_order("AAPL", "SELL", "MIS", "MKT", 15)

        sells = [t for t in ps.list_transactions() if t["side"] == "SELL"]
        assert len(sells) == 1
        assert sells[0]["quantity"] == 10
        assert pps.get_positions()[0]["quantity"] == -5

    def test_reset_removes_mirrored_rows_and_spares_real_ones(self, price):
        real_id = ps.add_transaction("MSFT", "BUY", 1, 300, "2026-01-02")
        pps.place_order("AAPL", "BUY", "CNC", "MKT", 10)
        assert len(ps.list_transactions()) == 2

        pps.reset_account()
        remaining = ps.list_transactions()
        assert [t["id"] for t in remaining] == [real_id]
        assert remaining[0]["source"] == "REAL"
