"""XIRR Newton-Raphson sanity tests."""
from __future__ import annotations

from datetime import date

from app.services.portfolio_service import xirr


def approx(actual, expected, tol=1e-3):
    return abs(actual - expected) < tol


class TestXIRR:
    def test_simple_doubling_in_one_year(self):
        # -100 today, +200 in one year => 100% IRR.
        cfs = [(date(2024, 1, 1), -100.0), (date(2025, 1, 1), 200.0)]
        r = xirr(cfs)
        assert r is not None
        assert approx(r, 1.0, tol=0.01)

    def test_flat_no_gain(self):
        # -100 today, +100 in one year => 0% IRR.
        cfs = [(date(2024, 1, 1), -100.0), (date(2025, 1, 1), 100.0)]
        r = xirr(cfs)
        assert r is not None
        assert approx(r, 0.0, tol=0.01)

    def test_half_year_doubling_high_irr(self):
        # -100 -> +200 in 6 months. Effective annual ~ 300%.
        cfs = [(date(2024, 1, 1), -100.0), (date(2024, 7, 1), 200.0)]
        r = xirr(cfs)
        assert r is not None
        assert r > 2.5  # 250%+ annualized

    def test_multiple_cashflows(self):
        cfs = [
            (date(2022, 1, 1), -1000.0),
            (date(2023, 1, 1), -500.0),
            (date(2024, 1, 1), -200.0),
            (date(2025, 1, 1), 2200.0),
        ]
        r = xirr(cfs)
        assert r is not None
        assert -0.5 < r < 1.0  # positive but sensible

    def test_returns_none_for_single_cashflow(self):
        assert xirr([(date(2024, 1, 1), -100.0)]) is None

    def test_returns_none_when_no_sign_change(self):
        # All negative -> no XIRR.
        cfs = [(date(2024, 1, 1), -100.0), (date(2025, 1, 1), -200.0)]
        assert xirr(cfs) is None

    def test_loss_negative_irr(self):
        cfs = [(date(2024, 1, 1), -100.0), (date(2025, 1, 1), 50.0)]
        r = xirr(cfs)
        assert r is not None
        assert -0.6 < r < -0.4  # ~ -50% annualized
