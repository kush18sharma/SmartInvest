"""Alert evaluation. Stored in SQLite, evaluated by the scheduler."""
from __future__ import annotations

import logging
from datetime import datetime
from typing import Any

from app.db import sqlite as sql
from app.services import notifier_service as notifier
from app.services import yfinance_service as yfs
from app.utils.symbols import normalize

log = logging.getLogger(__name__)

_VALID_METRICS = {"price", "change_pct", "pe", "pb", "dividend_yield"}
_VALID_OPS = {">", "<", ">=", "<=", "="}


def add_alert(symbol: str, metric: str, operator: str, threshold: float) -> int:
    sym = normalize(symbol)
    if metric not in _VALID_METRICS:
        raise ValueError(f"metric must be one of {sorted(_VALID_METRICS)}")
    if operator not in _VALID_OPS:
        raise ValueError(f"operator must be one of {sorted(_VALID_OPS)}")
    threshold_f = float(threshold)
    with sql.connection() as conn:
        c = conn.execute(
            "INSERT INTO alerts (symbol, metric, operator, threshold) "
            "VALUES (?, ?, ?, ?)",
            (sym, metric, operator, threshold_f),
        )
        return int(c.lastrowid or 0)


def list_alerts(active_only: bool = False) -> list[dict[str, Any]]:
    sql_q = (
        "SELECT id, symbol, metric, operator, threshold, triggered_at, "
        "is_active, created_at FROM alerts"
    )
    if active_only:
        sql_q += " WHERE is_active = 1"
    sql_q += " ORDER BY created_at DESC"
    with sql.connection() as conn:
        return [dict(r) for r in conn.execute(sql_q).fetchall()]


def delete_alert(alert_id: int) -> bool:
    with sql.connection() as conn:
        c = conn.execute("DELETE FROM alerts WHERE id = ?", (alert_id,))
        return c.rowcount > 0


def _compare(value: float, op: str, threshold: float) -> bool:
    return {
        ">": value > threshold,
        "<": value < threshold,
        ">=": value >= threshold,
        "<=": value <= threshold,
        "=": abs(value - threshold) < 1e-9,
    }[op]


def _format_alert(a: dict[str, Any], value: float) -> tuple[str, str]:
    sym = a["symbol"]
    metric = a["metric"]
    op = a["operator"]
    thr = a["threshold"]
    if metric in ("change_pct", "dividend_yield"):
        v_str = f"{value:.2f}%"
        t_str = f"{thr:.2f}%"
    else:
        v_str = f"{value:.2f}"
        t_str = f"{thr:.2f}"
    title = f"Alert: {sym}"
    body = f"{metric} {op} {t_str}  (now {v_str})"
    return title, body


def evaluate_alerts() -> list[dict[str, Any]]:
    """Run through active alerts; mark triggered ones; fire notifications."""
    triggered: list[dict[str, Any]] = []
    alerts = list_alerts(active_only=True)
    quotes_cache: dict[str, dict] = {}
    for a in alerts:
        sym = a["symbol"]
        if sym not in quotes_cache:
            try:
                quotes_cache[sym] = yfs.get_quote(sym)
            except Exception as exc:
                log.warning("Quote failed during alert eval for %s: %s", sym, exc)
                continue
        q = quotes_cache[sym]
        metric_map = {
            "price": q.get("last"),
            "change_pct": q.get("change_pct"),
            "pe": q.get("pe"),
            "pb": q.get("pb"),
            "dividend_yield": q.get("dividend_yield"),
        }
        val = metric_map.get(a["metric"])
        if val is None:
            continue
        if _compare(float(val), a["operator"], float(a["threshold"])):
            entry = {**a, "value": val}
            triggered.append(entry)
            try:
                title, body = _format_alert(a, float(val))
                delivery = notifier.send(title, body)
                entry["notified"] = delivery
            except Exception as e:
                log.warning("Notifier failed for alert %s: %s", a.get("id"), e)
                entry["notified"] = {"telegram": False, "desktop": False}
            with sql.connection() as conn:
                conn.execute(
                    "UPDATE alerts SET triggered_at = ?, is_active = 0 WHERE id = ?",
                    (datetime.utcnow().isoformat(timespec="seconds"), a["id"]),
                )
    return triggered
