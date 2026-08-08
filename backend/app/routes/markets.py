"""Global market board endpoints.

GET    /api/markets/blocks                    → block definitions (no quotes)
POST   /api/markets/blocks/{block}            → add a symbol to a block
POST   /api/markets/blocks/{block}/bulk       → add a pasted list of symbols
DELETE /api/markets/blocks/{block}/{item_id}  → remove a symbol
GET    /api/markets/board?blocks=a,b          → definitions with quotes attached
GET    /api/markets/movers?index=^GSPC        → gainers + losers for one index
"""
from __future__ import annotations

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, Field

from app.services import markets_service as ms

router = APIRouter(prefix="/api/markets", tags=["markets"])


class ItemIn(BaseModel):
    symbol: str = Field(min_length=1, max_length=20)
    label: str = Field(default="", max_length=ms.MAX_LABEL_LEN)


class BulkItemsIn(BaseModel):
    """One or more symbols, comma or space separated. 21 chars a symbol is
    generous for the cap on how many we will take."""

    symbols: str = Field(min_length=1, max_length=ms.MAX_BULK_SYMBOLS * 21)


def _parse_blocks(blocks: str | None) -> list[str] | None:
    if not blocks:
        return None
    wanted = [b.strip().lower() for b in blocks.split(",") if b.strip()]
    return wanted or None


@router.get("/blocks")
def get_blocks(blocks: str | None = Query(default=None, max_length=200)) -> dict:
    try:
        return {"blocks": ms.list_blocks(_parse_blocks(blocks))}
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.post("/blocks/{block}")
def add_item(block: str, payload: ItemIn) -> dict:
    try:
        return ms.add_item(block, payload.symbol, payload.label)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.post("/blocks/{block}/bulk")
def add_items(block: str, payload: BulkItemsIn) -> dict:
    try:
        return ms.add_items(block, payload.symbols)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.delete("/blocks/{block}/{item_id}")
def remove_item(block: str, item_id: int) -> dict:
    try:
        removed = ms.remove_item(block, item_id)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    if not removed:
        raise HTTPException(status_code=404, detail="Not found")
    return {"deleted": item_id}


@router.get("/board")
def board(blocks: str | None = Query(default=None, max_length=200)) -> dict:
    try:
        return ms.get_board(_parse_blocks(blocks))
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.get("/movers/coverage")
def movers_coverage() -> dict:
    return {"indices": ms.mover_indices()}


@router.get("/movers")
def movers(
    index: str = Query(..., max_length=20),
    limit: int = Query(default=10, ge=1, le=25),
) -> dict:
    try:
        return ms.get_movers(index, limit=limit)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
