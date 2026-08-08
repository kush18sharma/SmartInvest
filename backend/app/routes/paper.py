"""Paper broker endpoints.

GET    /api/paper/account              → cash, equity and P&L per currency
GET    /api/paper/positions            → open and closed-today positions
GET    /api/paper/orders               → order book, newest first
POST   /api/paper/orders               → place an order
DELETE /api/paper/orders/{id}          → cancel a resting order
POST   /api/paper/orders/evaluate      → run the fill engine now
POST   /api/paper/positions/square-off → flatten everything
GET    /api/paper/trades               → executed fills
GET    /api/paper/stats                → win rate, realized P&L, charges
POST   /api/paper/charges              → fee estimate for an unplaced order
POST   /api/paper/reset                → back to the opening balance
"""
from __future__ import annotations

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, Field

from app.services import paper_service as pps

router = APIRouter(prefix="/api/paper", tags=["paper"])


class OrderIn(BaseModel):
    symbol: str = Field(min_length=1, max_length=20)
    side: str = Field(pattern="^(BUY|SELL|buy|sell)$")
    product: str = Field(default="MIS", pattern="^(MIS|CNC|mis|cnc)$")
    order_type: str = Field(default="MKT", pattern="^(MKT|LMT|SL|SLM|mkt|lmt|sl|slm)$")
    quantity: float = Field(gt=0, le=1_000_000)
    limit_price: float | None = Field(default=None, ge=0)
    trigger_price: float | None = Field(default=None, ge=0)


class ChargesIn(BaseModel):
    symbol: str = Field(min_length=1, max_length=20)
    side: str = Field(pattern="^(BUY|SELL|buy|sell)$")
    product: str = Field(default="MIS", pattern="^(MIS|CNC|mis|cnc)$")
    price: float = Field(ge=0)
    quantity: float = Field(gt=0, le=1_000_000)


class SquareOffIn(BaseModel):
    product: str | None = Field(default=None, pattern="^(MIS|CNC|mis|cnc)$")


@router.get("/account")
def account() -> dict:
    return pps.get_account()


@router.get("/positions")
def positions() -> dict:
    return {"positions": pps.get_positions()}


@router.get("/orders")
def orders(
    status: str | None = Query(default=None, max_length=12),
    limit: int = Query(default=200, ge=1, le=500),
) -> dict:
    try:
        return {"orders": pps.list_orders(status, limit)}
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.post("/orders")
def place(payload: OrderIn) -> dict:
    try:
        return pps.place_order(
            symbol=payload.symbol,
            side=payload.side,
            product=payload.product,
            order_type=payload.order_type,
            quantity=payload.quantity,
            limit_price=payload.limit_price,
            trigger_price=payload.trigger_price,
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.delete("/orders/{order_id}")
def cancel(order_id: int) -> dict:
    try:
        order = pps.cancel_order(order_id)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    if order is None:
        raise HTTPException(status_code=404, detail="Not found")
    return order


@router.post("/orders/evaluate")
def evaluate() -> dict:
    return pps.evaluate_open_orders()


@router.post("/positions/square-off")
def square_off(payload: SquareOffIn | None = None) -> dict:
    try:
        return pps.square_off_all(payload.product if payload else None)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.get("/trades")
def trades(limit: int = Query(default=200, ge=1, le=500)) -> dict:
    return {"trades": pps.list_trades(limit)}


@router.get("/stats")
def stats() -> dict:
    return pps.get_stats()


@router.post("/charges")
def estimate_charges(payload: ChargesIn) -> dict:
    try:
        return pps.charges(
            payload.symbol, payload.side, payload.product,
            payload.price, payload.quantity,
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.post("/reset")
def reset() -> dict:
    return pps.reset_account()
