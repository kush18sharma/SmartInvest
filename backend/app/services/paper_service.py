"""A simulated broker: virtual cash, an order book, and MIS/CNC positions.

The point of this module is to be honest about the data it is built on.
Quotes are Yahoo's, roughly fifteen minutes delayed and cached for fifteen
more, and there is no bid, no ask and no order book anywhere in the app. So:

- Market orders fill at the delayed last price, and every fill records the
  basis it was priced on (`LAST`, `BAR_5M`, `TRIGGER`) rather than pretending
  to a precision it does not have.
- Resting limit and stop orders are matched against 5-minute bar high/low by
  a background pass, so a level touched between two checks still fills.
- A market order with no price behind it is rejected, never filled at a guess.

Positions are replayed from fills on every read, keyed by (symbol, product),
so an intraday and a delivery position in the same name stay separate the way
they would at a real broker.
"""
from __future__ import annotations

import logging
from datetime import datetime, timezone
from typing import Any

from app.config import get_settings
from app.db import sqlite as sql
from app.db.paper_schema import ensure_paper_tables
from app.services import portfolio_service as ps
from app.services import yfinance_service as yfs
from app.utils.symbols import classify, display_currency, is_indian, normalize

log = logging.getLogger(__name__)

SIDES = ("BUY", "SELL")
PRODUCTS = ("MIS", "CNC")
ORDER_TYPES = ("MKT", "LMT", "SL", "SLM")

# Instruments the broker refuses. An index is not a tradable instrument, and a
# Yahoo FX pair is a rate rather than something you can hold in MIS or CNC.
_UNTRADABLE = {"INDEX": "an index", "FX": "a currency pair"}

# A position smaller than this is zero; it only exists because floats.
_EPS = 1e-9


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


# ---------- Charges ----------
#
# Indian equity, modelled on the published discount-broker tariff: percentages
# of turnover, brokerage capped per executed order, and GST charged on the
# brokerage and the regulator/exchange lines but not on STT or stamp duty.
# US trades are commission-free, which is the market rate at every retail
# broker worth simulating.

_BROKERAGE_CAP = 20.0        # per executed order, intraday
_BROKERAGE_PCT = 0.0003      # 0.03% of turnover, intraday
_STT_MIS_SELL = 0.00025      # 0.025%, sell side only
_STT_CNC = 0.001             # 0.1%, both sides
_EXCHANGE_PCT = 0.0000297    # NSE equity transaction charge
_SEBI_PCT = 0.000001         # ₹10 per crore
_STAMP_MIS_BUY = 0.00003     # 0.003%, buy side only
_STAMP_CNC_BUY = 0.00015     # 0.015%, buy side only
_GST_PCT = 0.18

_FEE_LINES = ("brokerage", "stt", "exchange", "sebi", "stamp", "gst")


def charges(
    symbol: str,
    side: str,
    product: str,
    price: float,
    quantity: float,
) -> dict[str, Any]:
    """Statutory and broker charges on one executed order.

    Pure: no database, no network. The order-entry panel calls it for a live
    estimate and the fill path calls it for the real thing, so the number the
    user sees before committing is the number they get charged.
    """
    turnover = max(0.0, float(price) * float(quantity))
    currency = display_currency(symbol)
    lines = dict.fromkeys(_FEE_LINES, 0.0)

    if is_indian(symbol):
        buy = side.upper() == "BUY"
        if product.upper() == "MIS":
            lines["brokerage"] = min(_BROKERAGE_CAP, turnover * _BROKERAGE_PCT)
            lines["stt"] = 0.0 if buy else turnover * _STT_MIS_SELL
            lines["stamp"] = turnover * _STAMP_MIS_BUY if buy else 0.0
        else:
            # Delivery: no brokerage, but STT lands on both legs and is the
            # dominant cost.
            lines["stt"] = turnover * _STT_CNC
            lines["stamp"] = turnover * _STAMP_CNC_BUY if buy else 0.0
        lines["exchange"] = turnover * _EXCHANGE_PCT
        lines["sebi"] = turnover * _SEBI_PCT
        lines["gst"] = (
            lines["brokerage"] + lines["exchange"] + lines["sebi"]
        ) * _GST_PCT

    out: dict[str, Any] = {k: round(v, 2) for k, v in lines.items()}
    out["total"] = round(sum(out[k] for k in _FEE_LINES), 2)
    out["turnover"] = round(turnover, 2)
    out["currency"] = currency
    return out


# ---------- Funds ----------

def _starting_cash(currency: str) -> float:
    s = get_settings()
    if currency == "INR":
        return float(s.paper_starting_cash_inr)
    return float(s.paper_starting_cash_usd)


def _ensure_funds(conn: Any, currency: str) -> dict[str, Any]:
    """Fetch a currency's wallet, opening it at the seed balance if new.

    Wallets are created on first use rather than seeded upfront: which
    currencies matter depends entirely on what the user trades.
    """
    row = conn.execute(
        "SELECT currency, starting_cash, cash FROM paper_funds WHERE currency = ?",
        (currency,),
    ).fetchone()
    if row:
        return dict(row)
    seed = _starting_cash(currency)
    conn.execute(
        "INSERT INTO paper_funds (currency, starting_cash, cash, updated_at) "
        "VALUES (?, ?, ?, ?)",
        (currency, seed, seed, _now()),
    )
    return {"currency": currency, "starting_cash": seed, "cash": seed}


def _adjust_cash(conn: Any, currency: str, delta: float) -> None:
    _ensure_funds(conn, currency)
    conn.execute(
        "UPDATE paper_funds SET cash = cash + ?, updated_at = ? WHERE currency = ?",
        (delta, _now(), currency),
    )


# ---------- Position replay ----------

def _book(conn: Any) -> dict[tuple[str, str], dict[str, Any]]:
    """Replay every fill into positions keyed by (symbol, product).

    Signed quantities: a negative position is an intraday short. Averaging is
    done on the absolute size so the same code covers both directions, and a
    fill that crosses zero closes what was open and re-opens the remainder at
    the fill price.
    """
    rows = conn.execute(
        "SELECT symbol, side, product, quantity, price, fees, currency "
        "FROM paper_fills ORDER BY id"
    ).fetchall()

    book: dict[tuple[str, str], dict[str, Any]] = {}
    for f in rows:
        key = (f["symbol"], f["product"])
        p = book.setdefault(key, {
            "symbol": f["symbol"],
            "product": f["product"],
            "currency": f["currency"],
            "quantity": 0.0,
            "avg_price": 0.0,
            "realized": 0.0,
            "fees": 0.0,
            "closes": [],
        })
        signed = f["quantity"] if f["side"] == "BUY" else -f["quantity"]
        held = p["quantity"]
        p["fees"] += f["fees"]

        if abs(held) < _EPS or (held > 0) == (signed > 0):
            total = abs(held) + abs(signed)
            p["avg_price"] = (
                abs(held) * p["avg_price"] + abs(signed) * f["price"]
            ) / total
            p["quantity"] = held + signed
            continue

        closed_qty = min(abs(signed), abs(held))
        direction = 1.0 if held > 0 else -1.0
        pnl = (f["price"] - p["avg_price"]) * closed_qty * direction
        p["realized"] += pnl
        p["closes"].append({
            "symbol": f["symbol"],
            "product": f["product"],
            "quantity": closed_qty,
            "entry_price": p["avg_price"],
            "exit_price": f["price"],
            "pnl": pnl,
            "currency": f["currency"],
        })

        remaining = held + signed
        if abs(remaining) < _EPS:
            remaining = 0.0
        elif (remaining > 0) != (held > 0):
            p["avg_price"] = f["price"]
        p["quantity"] = remaining

    return book


def _held(conn: Any, symbol: str, product: str) -> float:
    p = _book(conn).get((symbol, product))
    return p["quantity"] if p else 0.0


def _long_exposure(conn: Any, symbol: str) -> float:
    """Net long quantity in a symbol across products.

    This is the figure the portfolio ledger mirrors. Shorts are excluded on
    purpose — see `_mirror_fill`.
    """
    return sum(
        max(0.0, p["quantity"])
        for (sym, _product), p in _book(conn).items()
        if sym == symbol
    )


# ---------- Pricing ----------

def _last_price(symbol: str) -> float | None:
    try:
        return yfs.get_quote(symbol).get("last")
    except Exception as exc:  # noqa: BLE001 - a missing quote is a rejection, not a crash
        log.warning("paper: no quote for %s: %s", symbol, exc)
        return None


def _immediate_fill_price(
    order_type: str,
    side: str,
    last: float | None,
    limit_price: float | None,
    trigger_price: float | None,
) -> float | None:
    """Fill price for an order that could execute the moment it is placed.

    Marketable limits fill at `last` rather than at the limit: the price is
    already through the limit, and taking the better of the two is what a real
    book would give you.
    """
    if last is None:
        return None
    buy = side == "BUY"
    if order_type == "MKT":
        return last
    if order_type == "LMT":
        marketable = last <= limit_price if buy else last >= limit_price
        return last if marketable else None

    triggered = last >= trigger_price if buy else last <= trigger_price
    if not triggered:
        return None
    if order_type == "SLM":
        return last
    marketable = last <= limit_price if buy else last >= limit_price
    return last if marketable else None


def _reference_price(
    order_type: str,
    last: float | None,
    limit_price: float | None,
    trigger_price: float | None,
) -> float | None:
    """The price a not-yet-filled order should be margined at."""
    if order_type == "MKT":
        return last
    if order_type in ("LMT", "SL"):
        return limit_price
    return trigger_price


# ---------- Order placement ----------

def _reserved_cash(conn: Any, currency: str) -> float:
    """Cash already committed to resting buy orders.

    Without this, the same rupee funds every limit order you place.
    """
    rows = conn.execute(
        "SELECT symbol, product, order_type, quantity, limit_price, trigger_price "
        "FROM paper_orders WHERE status = 'OPEN' AND side = 'BUY' AND currency = ?",
        (currency,),
    ).fetchall()
    total = 0.0
    for r in rows:
        price = _reference_price(
            r["order_type"], None, r["limit_price"], r["trigger_price"]
        )
        if price is None:
            continue
        fees = charges(r["symbol"], "BUY", r["product"], price, r["quantity"])["total"]
        total += price * r["quantity"] + fees
    return total


def _validate(
    symbol: str,
    side: str,
    product: str,
    order_type: str,
    quantity: float,
    limit_price: float | None,
    trigger_price: float | None,
) -> tuple[str, str, str, str, float]:
    sym = normalize(symbol)
    kind = classify(sym)
    if kind in _UNTRADABLE:
        raise ValueError(f"{sym} is {_UNTRADABLE[kind]} and cannot be traded")

    side_u = (side or "").upper()
    product_u = (product or "").upper()
    type_u = (order_type or "").upper()
    if side_u not in SIDES:
        raise ValueError("side must be BUY or SELL")
    if product_u not in PRODUCTS:
        raise ValueError("product must be MIS or CNC")
    if type_u not in ORDER_TYPES:
        raise ValueError("order_type must be one of MKT, LMT, SL, SLM")

    qty = float(quantity)
    if qty <= 0:
        raise ValueError("quantity must be greater than zero")

    if type_u in ("LMT", "SL") and not (limit_price and limit_price > 0):
        raise ValueError(f"{type_u} orders need a limit price")
    if type_u in ("SL", "SLM") and not (trigger_price and trigger_price > 0):
        raise ValueError(f"{type_u} orders need a trigger price")

    return sym, side_u, product_u, type_u, qty


def _check_buying_power(
    conn: Any,
    sym: str,
    side: str,
    product: str,
    qty: float,
    price: float,
    currency: str,
) -> None:
    """Reject anything the account cannot actually afford.

    There is no leverage here: an intraday short has to be covered in full,
    the same as a long. Delivery cannot be sold short at all, which is the
    rule at a real broker and also what keeps the mirrored portfolio ledger
    from growing positions that were never bought.
    """
    if side == "SELL" and product == "CNC":
        have = _held(conn, sym, "CNC")
        if qty > have + _EPS:
            raise ValueError(
                f"Delivery sell needs {qty:g} {sym} in the CNC position, "
                f"you hold {have:g}"
            )
        return

    exposure = qty
    if side == "SELL":
        # Only the part that opens a new short needs funding.
        held = _held(conn, sym, product)
        exposure = max(0.0, qty - max(0.0, held))
        if exposure < _EPS:
            return
    else:
        held = _held(conn, sym, product)
        if held < 0:
            # Buying back a short releases cash rather than consuming it.
            exposure = max(0.0, qty - abs(held))
            if exposure < _EPS:
                return

    fees = charges(sym, side, product, price, exposure)["total"]
    need = exposure * price + fees
    funds = _ensure_funds(conn, currency)
    available = funds["cash"] - _reserved_cash(conn, currency)
    if need > available + _EPS:
        raise ValueError(
            f"Insufficient {currency} funds: {need:,.2f} required, "
            f"{available:,.2f} available"
        )


def _mirror_fill(
    conn: Any,
    fill_id: int,
    fill: dict[str, Any],
    long_before: float,
    long_after: float,
) -> int | None:
    """Write the fill into the portfolio ledger as a PAPER transaction.

    What gets mirrored is the change in *long* exposure, not the fill itself.
    The portfolio's FIFO aggregation is long-only, so mirroring a short sale
    verbatim would book the whole proceeds as a realized gain and then leave a
    phantom lot behind when the short was covered. Mirroring the long leg
    keeps every number in Portfolio true; the short lives in the paper
    positions view, which understands signed quantities.
    """
    delta = long_after - long_before
    if abs(delta) < _EPS:
        return None

    qty = abs(delta)
    fees = fill["fees"] * (qty / fill["quantity"]) if fill["quantity"] else 0.0
    tx_id = ps.add_transaction(
        symbol=fill["symbol"],
        side="BUY" if delta > 0 else "SELL",
        quantity=qty,
        price=fill["price"],
        trade_date=fill["filled_at"][:10],
        fees=round(fees, 2),
        currency=fill["currency"],
        notes=f"Paper {fill['product']} order #{fill['order_id']}",
        source="PAPER",
        conn=conn,
    )
    conn.execute("UPDATE paper_fills SET tx_id = ? WHERE id = ?", (tx_id, fill_id))
    return tx_id


def _record_fill(
    conn: Any,
    order: dict[str, Any],
    price: float,
    basis: str,
) -> dict[str, Any]:
    """Execute an order in full, settle the cash, mirror it to the ledger."""
    qty = order["quantity"]
    sym = order["symbol"]
    fee = charges(sym, order["side"], order["product"], price, qty)["total"]
    gross = qty * price
    delta = -(gross + fee) if order["side"] == "BUY" else (gross - fee)
    now = _now()
    long_before = _long_exposure(conn, sym)

    cur = conn.execute(
        "INSERT INTO paper_fills "
        "(order_id, symbol, side, product, quantity, price, fees, currency, "
        " tx_id, fill_basis, filled_at) "
        "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        (
            order["id"], sym, order["side"], order["product"], qty, price, fee,
            order["currency"], None, basis, now,
        ),
    )
    fill_id = int(cur.lastrowid or 0)

    conn.execute(
        "UPDATE paper_orders SET status = 'FILLED', filled_qty = ?, "
        "avg_fill_price = ?, updated_at = ? WHERE id = ?",
        (qty, price, now, order["id"]),
    )
    _adjust_cash(conn, order["currency"], delta)

    fill = {
        "id": fill_id,
        "order_id": order["id"],
        "symbol": sym,
        "side": order["side"],
        "product": order["product"],
        "quantity": qty,
        "price": price,
        "fees": fee,
        "currency": order["currency"],
        "fill_basis": basis,
        "filled_at": now,
    }
    fill["tx_id"] = _mirror_fill(
        conn, fill_id, fill, long_before, _long_exposure(conn, sym)
    )
    return fill


def place_order(
    symbol: str,
    side: str,
    product: str,
    order_type: str = "MKT",
    quantity: float = 0,
    limit_price: float | None = None,
    trigger_price: float | None = None,
) -> dict[str, Any]:
    """Validate, fund-check, and either execute or rest an order."""
    sym, side_u, product_u, type_u, qty = _validate(
        symbol, side, product, order_type, quantity, limit_price, trigger_price
    )
    currency = display_currency(sym)
    last = _last_price(sym)
    ensure_paper_tables()

    with sql.connection() as conn:
        reference = _reference_price(type_u, last, limit_price, trigger_price)
        if reference is None:
            # Only a market order can get here: it has no price of its own and
            # the quote is missing. Record the refusal instead of guessing.
            order_id = _insert_order(
                conn, sym, side_u, product_u, type_u, qty,
                limit_price, trigger_price, currency,
                status="REJECTED",
                reason="No price available for this symbol right now",
            )
            return _order_row(conn, order_id)

        _check_buying_power(conn, sym, side_u, product_u, qty, reference, currency)

        order_id = _insert_order(
            conn, sym, side_u, product_u, type_u, qty,
            limit_price, trigger_price, currency, status="OPEN",
        )
        order = _order_row(conn, order_id)

        fill_price = _immediate_fill_price(
            type_u, side_u, last, limit_price, trigger_price
        )
        if fill_price is not None:
            basis = "TRIGGER" if type_u in ("SL", "SLM") else "LAST"
            _record_fill(conn, order, fill_price, basis)
            return _order_row(conn, order_id)

        return order


def _insert_order(
    conn: Any,
    symbol: str,
    side: str,
    product: str,
    order_type: str,
    quantity: float,
    limit_price: float | None,
    trigger_price: float | None,
    currency: str,
    status: str,
    reason: str = "",
) -> int:
    now = _now()
    cur = conn.execute(
        "INSERT INTO paper_orders "
        "(symbol, side, product, order_type, quantity, limit_price, "
        " trigger_price, status, currency, reject_reason, placed_at, updated_at) "
        "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        (
            symbol, side, product, order_type, quantity, limit_price,
            trigger_price, status, currency, reason, now, now,
        ),
    )
    return int(cur.lastrowid or 0)


def _order_row(conn: Any, order_id: int) -> dict[str, Any]:
    row = conn.execute(
        "SELECT * FROM paper_orders WHERE id = ?", (order_id,)
    ).fetchone()
    return dict(row) if row else {}


# ---------- Reads ----------

def list_orders(status: str | None = None, limit: int = 200) -> list[dict[str, Any]]:
    ensure_paper_tables()
    limit = max(1, min(int(limit), 500))
    with sql.connection() as conn:
        if status:
            st = status.upper()
            if st not in ("OPEN", "FILLED", "CANCELLED", "REJECTED"):
                raise ValueError(f"Unknown status: {status!r}")
            rows = conn.execute(
                "SELECT * FROM paper_orders WHERE status = ? "
                "ORDER BY id DESC LIMIT ?",
                (st, limit),
            ).fetchall()
        else:
            rows = conn.execute(
                "SELECT * FROM paper_orders ORDER BY id DESC LIMIT ?", (limit,)
            ).fetchall()
    return [dict(r) for r in rows]


def list_trades(limit: int = 200) -> list[dict[str, Any]]:
    ensure_paper_tables()
    limit = max(1, min(int(limit), 500))
    with sql.connection() as conn:
        rows = conn.execute(
            "SELECT f.*, o.order_type FROM paper_fills f "
            "JOIN paper_orders o ON o.id = f.order_id "
            "ORDER BY f.id DESC LIMIT ?",
            (limit,),
        ).fetchall()
    return [dict(r) for r in rows]


def get_positions() -> list[dict[str, Any]]:
    """Open positions, plus any that closed — an intraday round trip still has
    a P&L worth showing after the position is flat."""
    ensure_paper_tables()
    with sql.connection() as conn:
        book = _book(conn)

    out: list[dict[str, Any]] = []
    for p in book.values():
        qty = p["quantity"]
        open_position = abs(qty) > _EPS
        if not open_position and abs(p["realized"]) < _EPS:
            continue

        last = _last_price(p["symbol"]) if open_position else None
        value = last * qty if last is not None else None
        unrealized = (last - p["avg_price"]) * qty if last is not None else None
        pnl_pct = None
        if unrealized is not None and abs(qty) * p["avg_price"] > 0:
            pnl_pct = unrealized / (abs(qty) * p["avg_price"]) * 100

        out.append({
            "symbol": p["symbol"],
            "product": p["product"],
            "currency": p["currency"],
            "quantity": qty,
            "avg_price": p["avg_price"] if open_position else None,
            "last_price": last,
            "market_value": value,
            "unrealized": unrealized,
            "unrealized_pct": pnl_pct,
            "realized": p["realized"],
            "fees": p["fees"],
        })
    out.sort(key=lambda r: (abs(r["quantity"]) < _EPS, r["symbol"]))
    return out


def get_account() -> dict[str, Any]:
    """Wallets, exposure and P&L, bucketed by currency.

    Nothing is FX-converted: the rest of the app refuses to invent a rate and
    so does this.
    """
    ensure_paper_tables()
    with sql.connection() as conn:
        funds = [
            dict(r) for r in conn.execute(
                "SELECT currency, starting_cash, cash FROM paper_funds "
                "ORDER BY currency"
            ).fetchall()
        ]
        open_orders = conn.execute(
            "SELECT COUNT(*) AS n FROM paper_orders WHERE status = 'OPEN'"
        ).fetchone()["n"]

    positions = get_positions()
    wallets = []
    for f in funds:
        cur = f["currency"]
        rows = [p for p in positions if p["currency"] == cur]
        invested = sum(
            abs(p["quantity"]) * (p["avg_price"] or 0) for p in rows
        )
        market_value = sum(p["market_value"] or 0 for p in rows)
        unrealized = sum(p["unrealized"] or 0 for p in rows)
        realized = sum(p["realized"] for p in rows)
        fees = sum(p["fees"] for p in rows)
        wallets.append({
            "currency": cur,
            "starting_cash": f["starting_cash"],
            "cash": f["cash"],
            "invested": invested,
            "market_value": market_value,
            "unrealized": unrealized,
            "realized": realized,
            "fees": fees,
            "equity": f["cash"] + market_value,
            "pnl": (f["cash"] + market_value) - f["starting_cash"],
        })

    return {
        "wallets": wallets,
        # What a wallet will open at, for the currencies where one hasn't been
        # opened yet. Without it the order ticket has nothing to show as
        # available cash until the first fill, which reads as a zero balance.
        "opening_balances": {
            cur: _starting_cash(cur)
            for cur in ("INR", "USD")
            if not any(w["currency"] == cur for w in wallets)
        },
        "open_orders": open_orders,
        "as_of": _now(),
    }


def get_stats() -> dict[str, Any]:
    """Trading record, counted per closed quantity rather than per order."""
    ensure_paper_tables()
    with sql.connection() as conn:
        book = _book(conn)

    closes = [c for p in book.values() for c in p["closes"]]
    wins = [c for c in closes if c["pnl"] > 0]
    losses = [c for c in closes if c["pnl"] < 0]

    by_currency: dict[str, dict[str, Any]] = {}
    for p in book.values():
        b = by_currency.setdefault(p["currency"], {
            "realized": 0.0, "fees": 0.0, "gross_profit": 0.0, "gross_loss": 0.0,
            "best": None, "worst": None,
        })
        b["realized"] += p["realized"]
        b["fees"] += p["fees"]
        for c in p["closes"]:
            if c["pnl"] >= 0:
                b["gross_profit"] += c["pnl"]
            else:
                b["gross_loss"] += -c["pnl"]
            b["best"] = c["pnl"] if b["best"] is None else max(b["best"], c["pnl"])
            b["worst"] = c["pnl"] if b["worst"] is None else min(b["worst"], c["pnl"])
    for b in by_currency.values():
        b["net_realized"] = b["realized"] - b["fees"]
        b["profit_factor"] = (
            (b["gross_profit"] / b["gross_loss"]) if b["gross_loss"] > 0 else None
        )

    return {
        "trades": len(closes),
        "wins": len(wins),
        "losses": len(losses),
        "win_rate": (len(wins) / len(closes) * 100) if closes else None,
        "by_currency": by_currency,
    }


# ---------- Resting orders ----------

def _epoch(iso: str) -> float:
    dt = datetime.fromisoformat(iso)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.timestamp()


def _bar_fill_price(order: dict[str, Any], bar: dict[str, Any]) -> float | None:
    """Would this bar have executed the order?

    High/low rather than close, because a level touched inside the five
    minutes between two checks is a level that traded. Limits fill at the
    limit — the bar only proves the price was available, not how far through
    it went — and a triggered stop-market fills at the bar close.
    """
    high, low, close = bar.get("high"), bar.get("low"), bar.get("close")
    if high is None or low is None or close is None:
        return None

    buy = order["side"] == "BUY"
    limit = order["limit_price"]
    trigger = order["trigger_price"]
    kind = order["order_type"]

    def limit_touched() -> float | None:
        if limit is None:
            return None
        if buy and low <= limit:
            return limit
        if not buy and high >= limit:
            return limit
        return None

    if kind == "LMT":
        return limit_touched()

    if trigger is None:
        return None
    triggered = high >= trigger if buy else low <= trigger
    if not triggered:
        return None
    if kind == "SLM":
        return close
    return limit_touched()


def _first_touch(
    order: dict[str, Any], bars: list[dict[str, Any]]
) -> tuple[float, int] | None:
    placed = _epoch(order["placed_at"])
    for bar in bars:
        t = bar.get("time")
        # Intraday history stamps bars with Unix seconds; a bar that opened
        # before the order existed cannot have filled it.
        if not isinstance(t, (int, float)) or t < placed:
            continue
        price = _bar_fill_price(order, bar)
        if price is not None:
            return price, int(t)
    return None


def evaluate_open_orders() -> dict[str, Any]:
    """Match every resting order against the 5-minute bars since it was placed."""
    ensure_paper_tables()
    with sql.connection() as conn:
        orders = [
            dict(r) for r in conn.execute(
                "SELECT * FROM paper_orders WHERE status = 'OPEN' ORDER BY id"
            ).fetchall()
        ]
    if not orders:
        return {"checked": 0, "filled": []}

    # Fetch outside the write transaction: this is network I/O behind a cache,
    # and holding a SQLite write lock across it would block every reader.
    bars: dict[str, list[dict[str, Any]]] = {}
    for sym in sorted({o["symbol"] for o in orders}):
        try:
            bars[sym] = yfs.get_history(sym, period="1d", interval="5m")
        except Exception as exc:  # noqa: BLE001 - a missing series leaves orders resting
            log.warning("paper: no 5m bars for %s: %s", sym, exc)
            bars[sym] = []

    filled: list[dict[str, Any]] = []
    with sql.connection() as conn:
        for order in orders:
            hit = _first_touch(order, bars.get(order["symbol"]) or [])
            if hit is None:
                continue
            price, _ts = hit
            filled.append(_record_fill(conn, order, price, "BAR_5M"))
    if filled:
        log.info("paper: filled %d resting order(s)", len(filled))
    return {"checked": len(orders), "filled": filled}


def cancel_order(order_id: int) -> dict[str, Any] | None:
    ensure_paper_tables()
    with sql.connection() as conn:
        row = conn.execute(
            "SELECT * FROM paper_orders WHERE id = ?", (order_id,)
        ).fetchone()
        if row is None:
            return None
        if row["status"] != "OPEN":
            raise ValueError(f"Order #{order_id} is already {row['status'].lower()}")
        conn.execute(
            "UPDATE paper_orders SET status = 'CANCELLED', updated_at = ? "
            "WHERE id = ?",
            (_now(), order_id),
        )
        return _order_row(conn, order_id)


def square_off_all(product: str | None = None) -> dict[str, Any]:
    """Flatten every open position with opposing market orders.

    Going through `place_order` rather than writing fills directly keeps the
    order book, the cash and the mirrored ledger telling the same story.
    """
    wanted = (product or "").upper() or None
    if wanted and wanted not in PRODUCTS:
        raise ValueError("product must be MIS or CNC")

    orders: list[dict[str, Any]] = []
    for p in get_positions():
        qty = p["quantity"]
        if abs(qty) < _EPS:
            continue
        if wanted and p["product"] != wanted:
            continue
        try:
            orders.append(place_order(
                symbol=p["symbol"],
                side="SELL" if qty > 0 else "BUY",
                product=p["product"],
                order_type="MKT",
                quantity=abs(qty),
            ))
        except ValueError as exc:
            log.warning("paper: could not square off %s: %s", p["symbol"], exc)
    return {"squared_off": len(orders), "orders": orders}


def reset_account() -> dict[str, Any]:
    """Back to the opening balance: orders, fills and mirrored rows all go."""
    ensure_paper_tables()
    with sql.connection() as conn:
        tx_ids = [
            r["tx_id"] for r in conn.execute(
                "SELECT tx_id FROM paper_fills WHERE tx_id IS NOT NULL"
            ).fetchall()
        ]
        for tx_id in tx_ids:
            # Guarded on source so a reset can never delete a real trade, even
            # if an id were somehow stale.
            conn.execute(
                "DELETE FROM transactions WHERE id = ? AND source = 'PAPER'",
                (tx_id,),
            )
        conn.execute("DELETE FROM paper_fills")
        conn.execute("DELETE FROM paper_orders")
        conn.execute(
            "UPDATE paper_funds SET cash = starting_cash, updated_at = ?", (_now(),)
        )
    return {"reset": True, "transactions_removed": len(tx_ids)}
