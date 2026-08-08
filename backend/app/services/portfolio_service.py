"""Portfolio aggregation: positions, P&L, allocation, XIRR, realized gains."""
from __future__ import annotations

import csv
import io
import logging
from datetime import date, datetime
from typing import Any

from app.db import sqlite as sql
from app.services import yfinance_service as yfs
from app.utils.symbols import classify, display_currency, is_indian, normalize

log = logging.getLogger(__name__)


def _as_date(value: Any) -> date:
    """
    Coerce a trade_date to `date`.

    The transactions table declares `trade_date DATE` and the connection is
    opened with `detect_types=PARSE_DECLTYPES`, so rows read back from SQLite
    already carry `datetime.date`. Values that have not made the round trip
    (CSV import rows, caller-supplied literals) are still strings. Accept both
    rather than assuming either.
    """
    if isinstance(value, date):
        return value
    return datetime.strptime(str(value), "%Y-%m-%d").date()


# ----- Transaction CRUD -------------------------------------------------------

def add_transaction(
    symbol: str,
    side: str,
    quantity: float,
    price: float,
    trade_date: str,
    fees: float = 0.0,
    currency: str | None = None,
    notes: str = "",
    source: str = "REAL",
    conn: Any = None,
) -> int:
    """Record a trade in the ledger.

    `source` marks who wrote the row: 'REAL' for the user's own trades,
    'PAPER' for a fill mirrored out of the paper broker. `conn` lets a caller
    that already holds a write transaction (the paper broker settling a fill)
    insert on the same connection instead of opening a second one, which
    SQLite would block on.
    """
    sym = normalize(symbol)
    side_u = side.upper()
    if side_u not in ("BUY", "SELL"):
        raise ValueError("side must be BUY or SELL")
    if quantity <= 0 or price < 0 or fees < 0:
        raise ValueError("quantity > 0, price >= 0, fees >= 0")
    # Validate date format strictly (parsed, not concatenated)
    try:
        datetime.strptime(trade_date, "%Y-%m-%d")
    except ValueError as exc:
        raise ValueError("trade_date must be YYYY-MM-DD") from exc
    cur = currency or display_currency(sym)
    # Truncate notes to a reasonable length to prevent unbounded storage
    notes = (notes or "")[:1000]
    src = "PAPER" if source.upper() == "PAPER" else "REAL"
    args = (sym, side_u, quantity, price, fees, cur, trade_date, notes, src)

    if conn is not None:
        return _insert_transaction(conn, args)
    with sql.connection() as own:
        return _insert_transaction(own, args)


def _insert_transaction(conn: Any, args: tuple) -> int:
    c = conn.execute(
        """
        INSERT INTO transactions
            (symbol, side, quantity, price, fees, currency, trade_date, notes, source)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        args,
    )
    return int(c.lastrowid or 0)


def list_transactions() -> list[dict[str, Any]]:
    with sql.connection() as conn:
        rows = conn.execute(
            "SELECT id, symbol, side, quantity, price, fees, currency, "
            "trade_date, notes, source, created_at FROM transactions "
            "ORDER BY trade_date DESC, id DESC"
        ).fetchall()
    return [dict(r) for r in rows]


def delete_transaction(tx_id: int) -> bool:
    with sql.connection() as conn:
        c = conn.execute("DELETE FROM transactions WHERE id = ?", (tx_id,))
        return c.rowcount > 0


# ----- CSV import -------------------------------------------------------------

REQUIRED_CSV_COLS = {"symbol", "side", "quantity", "price", "trade_date"}


def import_transactions_csv(content: str) -> dict[str, Any]:
    """Import transactions from CSV. Header columns required:
    symbol, side, quantity, price, trade_date, [fees], [currency], [notes].
    """
    reader = csv.DictReader(io.StringIO(content))
    if not reader.fieldnames or not REQUIRED_CSV_COLS.issubset(set(reader.fieldnames)):
        raise ValueError(
            f"CSV missing required columns: {sorted(REQUIRED_CSV_COLS)}"
        )

    inserted = 0
    errors: list[dict[str, Any]] = []
    for i, row in enumerate(reader, start=2):  # start=2 to account for header
        try:
            add_transaction(
                symbol=row["symbol"],
                side=row["side"],
                quantity=float(row["quantity"]),
                price=float(row["price"]),
                trade_date=row["trade_date"],
                fees=float(row.get("fees") or 0),
                currency=row.get("currency") or None,
                notes=row.get("notes") or "",
            )
            inserted += 1
        except Exception as exc:
            errors.append({"row": i, "error": str(exc)})
    return {"inserted": inserted, "errors": errors}


# ----- Aggregation: positions, P&L, allocation --------------------------------

def _positions_from_transactions(txs: list[dict[str, Any]]) -> dict[str, dict[str, Any]]:
    """FIFO-like net position aggregation. For long-only personal investing."""
    pos: dict[str, dict[str, Any]] = {}
    # Sort old->new for cost-basis math
    txs_sorted = sorted(txs, key=lambda r: (r["trade_date"], r["id"]))
    for t in txs_sorted:
        sym = t["symbol"]
        p = pos.setdefault(sym, {
            "symbol": sym,
            "quantity": 0.0,
            "cost_basis": 0.0,  # cumulative net cost (after sells reduce)
            "currency": t["currency"],
            "buys_qty": 0.0,
            "sells_qty": 0.0,
            "realized_gain": 0.0,
            "lots": [],  # FIFO buy lots
        })
        if t["side"] == "BUY":
            p["quantity"] += t["quantity"]
            p["cost_basis"] += t["quantity"] * t["price"] + t["fees"]
            p["buys_qty"] += t["quantity"]
            p["lots"].append({
                "qty_remaining": t["quantity"],
                "price": t["price"],
                "date": t["trade_date"],
            })
        else:  # SELL
            qty = t["quantity"]
            p["quantity"] -= qty
            p["sells_qty"] += qty
            sell_proceeds = qty * t["price"] - t["fees"]
            # FIFO match
            qty_to_match = qty
            cost_consumed = 0.0
            while qty_to_match > 1e-9 and p["lots"]:
                lot = p["lots"][0]
                take = min(lot["qty_remaining"], qty_to_match)
                cost_consumed += take * lot["price"]
                lot["qty_remaining"] -= take
                qty_to_match -= take
                if lot["qty_remaining"] <= 1e-9:
                    p["lots"].pop(0)
            p["cost_basis"] -= cost_consumed
            p["realized_gain"] += sell_proceeds - cost_consumed
    return pos


def get_positions() -> list[dict[str, Any]]:
    """Return open positions with live valuation (delayed quotes)."""
    txs = list_transactions()
    pos = _positions_from_transactions(txs)
    out: list[dict[str, Any]] = []
    for sym, p in pos.items():
        if p["quantity"] <= 1e-9:
            continue
        try:
            quote = yfs.get_quote(sym)
            last = quote.get("last")
            sector = quote.get("sector")
        except Exception as exc:
            log.warning("Quote failed for %s: %s", sym, exc)
            last = None
            sector = None

        avg_cost = (p["cost_basis"] / p["quantity"]) if p["quantity"] > 0 else None
        market_value = (last * p["quantity"]) if last else None
        unrealized = (
            (market_value - p["cost_basis"]) if (market_value is not None) else None
        )
        unrealized_pct = (
            (unrealized / p["cost_basis"]) * 100
            if (unrealized is not None and p["cost_basis"] > 0)
            else None
        )

        out.append({
            "symbol": sym,
            "asset_class": classify(sym),
            "currency": p["currency"],
            "quantity": p["quantity"],
            "avg_cost": avg_cost,
            "last_price": last,
            "cost_basis": p["cost_basis"],
            "market_value": market_value,
            "unrealized_gain": unrealized,
            "unrealized_gain_pct": unrealized_pct,
            "realized_gain": p["realized_gain"],
            "sector": sector,
        })
    out.sort(key=lambda r: (r.get("market_value") or 0), reverse=True)
    return out


def get_summary() -> dict[str, Any]:
    """Top-line portfolio totals, by-currency and converted to a base currency.

    For simplicity we keep totals in original currency buckets; a UI-side
    converter can apply user-provided FX. Aggregating mixed currencies into a
    single number without explicit FX would be misleading for personal accounting.
    """
    positions = get_positions()
    totals: dict[str, dict[str, float]] = {}
    for p in positions:
        c = p["currency"]
        b = totals.setdefault(c, {"market_value": 0.0, "cost_basis": 0.0,
                                  "unrealized": 0.0, "realized": 0.0})
        if p["market_value"]:
            b["market_value"] += p["market_value"]
        b["cost_basis"] += p["cost_basis"]
        if p["unrealized_gain"]:
            b["unrealized"] += p["unrealized_gain"]
        b["realized"] += p["realized_gain"]
    return {
        "positions_count": len(positions),
        "by_currency": totals,
        "positions": positions,
    }


# ----- Allocation views -------------------------------------------------------

def get_allocation() -> dict[str, Any]:
    """Allocation slices + concentration warnings."""
    positions = get_positions()
    total = sum(p["market_value"] or 0 for p in positions)

    def bucket(key_fn) -> list[dict[str, Any]]:
        b: dict[str, float] = {}
        for p in positions:
            k = key_fn(p) or "Unknown"
            b[k] = b.get(k, 0) + (p["market_value"] or 0)
        items = [
            {"key": k, "value": v, "pct": (v / total * 100) if total else 0}
            for k, v in b.items()
        ]
        items.sort(key=lambda x: x["value"], reverse=True)
        return items

    def geo(p: dict) -> str:
        return "India" if is_indian(p["symbol"]) else (
            "Crypto" if classify(p["symbol"]) == "CRYPTO" else "US/Global"
        )

    by_sector = bucket(lambda p: p.get("sector"))
    by_geography = bucket(geo)
    by_asset = bucket(lambda p: p.get("asset_class"))

    warnings: list[dict[str, Any]] = []
    for p in positions:
        if total and p["market_value"] and (p["market_value"] / total) > 0.10:
            warnings.append({
                "type": "position",
                "label": p["symbol"],
                "pct": p["market_value"] / total * 100,
                "message": f"{p['symbol']} is {p['market_value']/total*100:.1f}% of portfolio (>10%)",
            })
    for s in by_sector:
        if s["pct"] > 25:
            warnings.append({
                "type": "sector",
                "label": s["key"],
                "pct": s["pct"],
                "message": f"Sector '{s['key']}' is {s['pct']:.1f}% (>25%)",
            })

    return {
        "total_market_value": total,
        "by_sector": by_sector,
        "by_geography": by_geography,
        "by_asset_class": by_asset,
        "concentration_warnings": warnings,
    }


# ----- Realized gains report (tax-friendly) ----------------------------------

def realized_gains_report() -> dict[str, Any]:
    """Match each SELL to FIFO BUY lots and classify by holding period.

    Indian rules (equity):
      - LTCG if holding > 12 months
      - STCG otherwise
    US rules:
      - LTCG if holding > 12 months
      - STCG otherwise
    Both jurisdictions use the same 12-month threshold for the report.
    """
    txs = sorted(list_transactions(), key=lambda r: (r["trade_date"], r["id"]))
    lots_by_symbol: dict[str, list[dict[str, Any]]] = {}
    realized: list[dict[str, Any]] = []

    for t in txs:
        sym = t["symbol"]
        lots = lots_by_symbol.setdefault(sym, [])
        if t["side"] == "BUY":
            lots.append({
                "qty_remaining": t["quantity"],
                "price": t["price"],
                "date": t["trade_date"],
            })
        else:
            qty_to_match = t["quantity"]
            sell_date = _as_date(t["trade_date"])
            sell_price = t["price"]
            while qty_to_match > 1e-9 and lots:
                lot = lots[0]
                take = min(lot["qty_remaining"], qty_to_match)
                buy_date = _as_date(lot["date"])
                holding_days = (sell_date - buy_date).days
                term = "LTCG" if holding_days > 365 else "STCG"
                cost = take * lot["price"]
                proceeds = take * sell_price
                realized.append({
                    "symbol": sym,
                    "buy_date": lot["date"],
                    "sell_date": t["trade_date"],
                    "quantity": take,
                    "buy_price": lot["price"],
                    "sell_price": sell_price,
                    "cost": cost,
                    "proceeds": proceeds,
                    "gain": proceeds - cost,
                    "holding_days": holding_days,
                    "term": term,
                    "currency": t["currency"],
                    "jurisdiction": "INDIA" if is_indian(sym) else "US",
                })
                lot["qty_remaining"] -= take
                qty_to_match -= take
                if lot["qty_remaining"] <= 1e-9:
                    lots.pop(0)

    summary: dict[str, dict[str, float]] = {}
    for r in realized:
        key = f"{r['jurisdiction']}_{r['term']}_{r['currency']}"
        s = summary.setdefault(key, {"gain": 0.0, "count": 0})
        s["gain"] += r["gain"]
        s["count"] += 1

    return {"lots": realized, "summary": summary}


# ----- XIRR -------------------------------------------------------------------

def _xnpv(rate: float, cashflows: list[tuple[date, float]]) -> float:
    if not cashflows:
        return 0.0
    t0 = cashflows[0][0]
    return sum(cf / ((1 + rate) ** ((d - t0).days / 365.0)) for d, cf in cashflows)


def xirr(cashflows: list[tuple[date, float]], guess: float = 0.1) -> float | None:
    """Newton-Raphson XIRR. Returns annualized rate as decimal."""
    if len(cashflows) < 2:
        return None
    if not (any(cf > 0 for _, cf in cashflows) and any(cf < 0 for _, cf in cashflows)):
        return None

    rate = guess
    for _ in range(100):
        npv = _xnpv(rate, cashflows)
        # Numerical derivative
        d_rate = 1e-5
        deriv = (_xnpv(rate + d_rate, cashflows) - npv) / d_rate
        if abs(deriv) < 1e-12:
            break
        new_rate = rate - npv / deriv
        if abs(new_rate - rate) < 1e-7:
            return new_rate
        rate = max(new_rate, -0.999)
    return rate if abs(_xnpv(rate, cashflows)) < 1.0 else None


def portfolio_xirr() -> dict[str, Any]:
    """XIRR per currency (we don't auto-FX). Buys are negative cashflows; sells
    positive; final marker = current market value as positive cashflow today."""
    txs = list_transactions()
    by_ccy: dict[str, list[tuple[date, float]]] = {}
    for t in txs:
        d = _as_date(t["trade_date"])
        amount = t["quantity"] * t["price"]
        if t["side"] == "BUY":
            amount = -(amount + t["fees"])
        else:
            amount = amount - t["fees"]
        by_ccy.setdefault(t["currency"], []).append((d, amount))

    # Add current MV per currency
    summary = get_summary()
    today = date.today()
    for ccy, totals in summary["by_currency"].items():
        if totals["market_value"] > 0:
            by_ccy.setdefault(ccy, []).append((today, totals["market_value"]))

    out: dict[str, Any] = {}
    for ccy, cfs in by_ccy.items():
        cfs.sort(key=lambda x: x[0])
        rate = xirr(cfs)
        out[ccy] = {"xirr_pct": (rate * 100) if rate is not None else None,
                    "cashflow_count": len(cfs)}
    return out
