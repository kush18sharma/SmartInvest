"""Screener filter validation. Ensures untrusted columns/ops are rejected."""
from __future__ import annotations

import pytest

from app.services.screener_service import run_screen


class TestFilterValidation:
    def test_invalid_column_rejected(self):
        with pytest.raises(ValueError):
            run_screen([{"column": "users; DROP TABLE", "op": "<", "value": 1}])

    def test_invalid_op_rejected(self):
        with pytest.raises(ValueError):
            run_screen([{"column": "pe", "op": "LIKE", "value": 1}])

    def test_non_numeric_value_rejected(self):
        with pytest.raises(ValueError):
            run_screen([{"column": "pe", "op": "<", "value": "abc"}])

    def test_limit_too_large(self):
        with pytest.raises(ValueError):
            run_screen([], limit=10_000)

    def test_limit_too_small(self):
        with pytest.raises(ValueError):
            run_screen([], limit=0)

    def test_sort_dir_validated(self):
        with pytest.raises(ValueError):
            run_screen([], sort_dir="random")

    def test_sort_by_validated(self):
        with pytest.raises(ValueError):
            run_screen([], sort_by="evil_column")

    def test_valid_filters_no_crash(self):
        # No data in test DB yet; should return empty without crashing.
        rows = run_screen([{"column": "pe", "op": "<", "value": 20}], limit=10)
        assert isinstance(rows, list)


class TestUniverses:
    def test_built_ins_present(self):
        from app.services.screener_service import get_universes
        u = get_universes()
        assert "SP500_SAMPLE" in u
        assert "NIFTY50" in u
        assert len(u["SP500_SAMPLE"]) > 10
        assert len(u["NIFTY50"]) > 10
