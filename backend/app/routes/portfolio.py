from __future__ import annotations

from fastapi import APIRouter, File, HTTPException, UploadFile
from pydantic import BaseModel, Field

from app.services import performance_service as perf
from app.services import portfolio_service as ps

router = APIRouter(prefix="/api/portfolio", tags=["portfolio"])


class TransactionIn(BaseModel):
    symbol: str = Field(min_length=1, max_length=20)
    side: str = Field(pattern="^(BUY|SELL|buy|sell)$")
    quantity: float = Field(gt=0)
    price: float = Field(ge=0)
    fees: float = Field(default=0, ge=0)
    currency: str | None = Field(default=None, max_length=4)
    trade_date: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    notes: str = Field(default="", max_length=1000)


@router.post("/transactions")
def add_tx(payload: TransactionIn) -> dict:
    try:
        tx_id = ps.add_transaction(
            symbol=payload.symbol,
            side=payload.side,
            quantity=payload.quantity,
            price=payload.price,
            fees=payload.fees,
            currency=payload.currency,
            trade_date=payload.trade_date,
            notes=payload.notes,
        )
        return {"id": tx_id}
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.get("/transactions")
def list_tx() -> dict:
    return {"transactions": ps.list_transactions()}


@router.delete("/transactions/{tx_id}")
def delete_tx(tx_id: int) -> dict:
    if not ps.delete_transaction(tx_id):
        raise HTTPException(status_code=404, detail="Not found")
    return {"deleted": tx_id}


@router.post("/transactions/import")
async def import_csv(file: UploadFile = File(...)) -> dict:
    if not file.filename or not file.filename.lower().endswith(".csv"):
        raise HTTPException(status_code=400, detail="Only .csv files supported")
    raw = await file.read()
    if len(raw) > 5 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="File too large (max 5MB)")
    try:
        text = raw.decode("utf-8")
    except UnicodeDecodeError:
        raise HTTPException(status_code=400, detail="File must be UTF-8")
    try:
        return ps.import_transactions_csv(text)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.get("/positions")
def positions() -> dict:
    return {"positions": ps.get_positions()}


@router.get("/summary")
def summary() -> dict:
    return ps.get_summary()


@router.get("/allocation")
def allocation() -> dict:
    return ps.get_allocation()


@router.get("/realized")
def realized() -> dict:
    return ps.realized_gains_report()


@router.get("/xirr")
def xirr() -> dict:
    return {"xirr": ps.portfolio_xirr()}


@router.get("/performance")
def performance() -> dict:
    return perf.get_performance()
