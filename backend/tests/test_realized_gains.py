"""FIFO realized gains report tests.

Builds a small portfolio in the test SQLite DB (isolated via conftest) and
verifies FIFO matching, LTCG/STCG classification, and totals.
"""
from __future__ import annotations

from app.db import sqlite as sql
from app.services import portfolio_service as ps


def _clear_transactions():
    with sql.connection() as conn:
        conn.execute("DELETE FROM transactions")


class TestRealizedGains:
    def setup_method(self):
        sql.init_db()
        _clear_transactions()

    def test_single_round_trip_stcg(self):
        # Buy 10 @ $100 on 2024-01-15, sell 10 @ $150 on 2024-06-10 (< 12mo => STCG)
        ps.add_transaction("AAPL", "BUY", 10, 100, "2024-01-15")
        ps.add_transaction("AAPL", "SELL", 10, 150, "2024-06-10")
        report = ps.realized_gains_report()
        assert len(report["lots"]) == 1
        lot = report["lots"][0]
        assert lot["symbol"] == "AAPL"
        assert lot["term"] == "STCG"
        assert lot["jurisdiction"] == "US"
        assert lot["gain"] == 500.0  # (150 - 100) * 10
        assert lot["quantity"] == 10

    def test_round_trip_ltcg(self):
        # Hold > 12 months -> LTCG
        ps.add_transaction("MSFT", "BUY", 5, 200, "2023-01-15")
        ps.add_transaction("MSFT", "SELL", 5, 300, "2024-06-10")
        r = ps.realized_gains_report()
        assert len(r["lots"]) == 1
        assert r["lots"][0]["term"] == "LTCG"
        assert r["lots"][0]["gain"] == 500.0

    def test_fifo_across_multiple_lots(self):
        # Three buys at different prices, one sell of partial size should pick
        # the oldest buys first.
        ps.add_transaction("AAPL", "BUY", 10, 100, "2024-01-01")  # lot 1
        ps.add_transaction("AAPL", "BUY", 10, 120, "2024-03-01")  # lot 2
        ps.add_transaction("AAPL", "BUY", 10, 140, "2024-06-01")  # lot 3
        ps.add_transaction("AAPL", "SELL", 15, 200, "2024-09-01")
        r = ps.realized_gains_report()
        # Should produce two matched lots: 10 from lot1 + 5 from lot2.
        assert len(r["lots"]) == 2
        # First match: 10 @ 100 vs sell 200 = +1000
        # Second match: 5 @ 120 vs sell 200 = +400
        gains = sorted(l["gain"] for l in r["lots"])
        assert gains == [400.0, 1000.0]

    def test_indian_classification(self):
        # NSE symbol => jurisdiction INDIA.
        ps.add_transaction("RELIANCE.NS", "BUY", 100, 2500, "2024-02-01")
        ps.add_transaction("RELIANCE.NS", "SELL", 100, 2700, "2024-08-01")
        r = ps.realized_gains_report()
        assert len(r["lots"]) == 1
        assert r["lots"][0]["jurisdiction"] == "INDIA"
        assert r["lots"][0]["term"] == "STCG"  # ~6 months

    def test_summary_keys(self):
        ps.add_transaction("AAPL", "BUY", 10, 100, "2024-01-01")
        ps.add_transaction("AAPL", "SELL", 10, 150, "2024-06-01")
        ps.add_transaction("RELIANCE.NS", "BUY", 5, 2500, "2024-01-01")
        ps.add_transaction("RELIANCE.NS", "SELL", 5, 2700, "2024-06-01")
        r = ps.realized_gains_report()
        assert "US_STCG_USD" in r["summary"]
        assert "INDIA_STCG_INR" in r["summary"]
        assert r["summary"]["US_STCG_USD"]["gain"] == 500.0
        assert r["summary"]["INDIA_STCG_INR"]["gain"] == 1000.0

    def test_loss_negative_gain(self):
        ps.add_transaction("XYZ", "BUY", 10, 100, "2024-01-01")
        ps.add_transaction("XYZ", "SELL", 10, 80, "2024-03-01")
        r = ps.realized_gains_report()
        assert r["lots"][0]["gain"] == -200.0
