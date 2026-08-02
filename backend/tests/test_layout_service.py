"""Layout persistence: round-trip, overwrite, reset, and the guards on input."""
from __future__ import annotations

import json

import pytest

from app.db import sqlite as sql
from app.services import layout_service as svc

SAMPLE = {
    "grid": {"root": {"type": "leaf", "data": {"views": ["chart"]}}},
    "panels": {"chart": {"id": "chart", "contentComponent": "chart"}},
}


@pytest.fixture(autouse=True)
def clean_layouts():
    svc.reset_layout("pytest")
    yield
    svc.reset_layout("pytest")


def test_absent_layout_reads_as_none():
    assert svc.get_layout("pytest") is None


def test_round_trip():
    svc.save_layout(SAMPLE, "pytest")
    assert svc.get_layout("pytest") == SAMPLE


def test_save_overwrites_rather_than_duplicating():
    svc.save_layout(SAMPLE, "pytest")
    svc.save_layout({"grid": {}, "panels": {}}, "pytest")

    assert svc.get_layout("pytest") == {"grid": {}, "panels": {}}
    with sql.connection() as conn:
        rows = conn.execute(
            "SELECT COUNT(*) AS n FROM layouts WHERE name = ?", ("pytest",)
        ).fetchone()
    assert rows["n"] == 1


def test_reset_reports_whether_anything_was_removed():
    svc.save_layout(SAMPLE, "pytest")
    assert svc.reset_layout("pytest") is True
    assert svc.reset_layout("pytest") is False
    assert svc.get_layout("pytest") is None


def test_layouts_are_namespaced_by_name():
    svc.save_layout(SAMPLE, "pytest")
    assert svc.get_layout("some-other-workspace") is None


def test_rejects_non_object_layout():
    with pytest.raises(ValueError):
        svc.save_layout(["not", "an", "object"], "pytest")  # type: ignore[arg-type]


def test_rejects_oversized_layout():
    with pytest.raises(ValueError, match="too large"):
        svc.save_layout({"blob": "x" * (svc.MAX_LAYOUT_BYTES + 1)}, "pytest")


def test_corrupt_row_reads_as_absent():
    """A layout we cannot parse must degrade to the default, not 500."""
    svc.save_layout(SAMPLE, "pytest")
    with sql.connection() as conn:
        conn.execute(
            "UPDATE layouts SET layout_json = ? WHERE name = ?", ("{not json", "pytest")
        )

    assert svc.get_layout("pytest") is None


def test_stored_json_is_compact():
    svc.save_layout(SAMPLE, "pytest")
    with sql.connection() as conn:
        row = conn.execute(
            "SELECT layout_json FROM layouts WHERE name = ?", ("pytest",)
        ).fetchone()
    assert row["layout_json"] == json.dumps(SAMPLE, separators=(",", ":"))
