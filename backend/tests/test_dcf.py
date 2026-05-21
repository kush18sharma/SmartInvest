"""Valuation model sanity tests."""
from __future__ import annotations

from app.services.analytics_service import dcf_value, graham_number


class TestGrahamNumber:
    def test_basic_calculation(self):
        # √(22.5 × 5 × 25) = √2812.5 ≈ 53.03
        g = graham_number(eps=5, book_value=25)
        assert g is not None
        assert 52 < g < 54

    def test_none_for_negative_eps(self):
        assert graham_number(-2, 25) is None

    def test_none_for_negative_book(self):
        assert graham_number(5, -10) is None

    def test_none_for_zero(self):
        assert graham_number(0, 25) is None
        assert graham_number(5, 0) is None

    def test_none_for_missing(self):
        assert graham_number(None, 25) is None
        assert graham_number(5, None) is None


class TestDCF:
    def test_basic_positive(self):
        v = dcf_value(
            fcf_per_share=10.0,
            growth_rate=0.05,
            discount_rate=0.10,
            terminal_growth=0.02,
            years=10,
        )
        assert v is not None
        assert v > 0
        # 10 / (10% - 2%) = 125 as a rough no-growth ceiling reference.
        # With 5% growth and 10y, value should be higher than perpetuity at 0% growth.

    def test_higher_growth_higher_value(self):
        low = dcf_value(10, 0.02, 0.10, 0.02, 10)
        high = dcf_value(10, 0.08, 0.10, 0.02, 10)
        assert low is not None and high is not None
        assert high > low

    def test_higher_discount_lower_value(self):
        low_d = dcf_value(10, 0.05, 0.08, 0.02, 10)
        high_d = dcf_value(10, 0.05, 0.12, 0.02, 10)
        assert low_d is not None and high_d is not None
        assert low_d > high_d

    def test_returns_none_if_discount_le_terminal(self):
        # Required: discount > terminal_growth to avoid divide-by-zero.
        assert dcf_value(10, 0.05, 0.02, 0.02, 10) is None
        assert dcf_value(10, 0.05, 0.02, 0.05, 10) is None

    def test_returns_none_for_negative_fcf(self):
        assert dcf_value(-1, 0.05, 0.10, 0.02, 10) is None

    def test_returns_none_for_zero_fcf(self):
        assert dcf_value(0, 0.05, 0.10, 0.02, 10) is None
