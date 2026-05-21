"""Supply chain dependency map endpoints.

GET  /api/supply-chain/{symbol}  → suppliers + customers for a focal ticker
GET  /api/supply-chain           → list all (debug / export)
POST /api/supply-chain           → add a new link
DELETE /api/supply-chain/{id}    → remove a link
"""
from __future__ import annotations

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, Field

from app.services import supply_chain_service as scs

router = APIRouter(prefix="/api/supply-chain", tags=["supply-chain"])


class LinkIn(BaseModel):
    customer: str = Field(min_length=1, max_length=20)
    supplier: str = Field(min_length=1, max_length=20)
    product: str = Field(min_length=1, max_length=200)
    source_url: str = Field(default="", max_length=500)
    notes: str = Field(default="", max_length=2_000)


@router.get("/{symbol}")
def get(symbol: str) -> dict:
    try:
        return scs.get_for_symbol(symbol)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.get("/{symbol}/graph")
def graph(symbol: str, depth: int = Query(default=2, ge=1, le=3)) -> dict:
    try:
        return scs.get_graph(symbol, depth=depth)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.get("")
def list_all(limit: int = Query(default=1000, ge=1, le=5000)) -> dict:
    return {"links": scs.list_all(limit=limit)}


@router.post("")
def create(payload: LinkIn) -> dict:
    try:
        link_id = scs.add_link(
            payload.customer,
            payload.supplier,
            payload.product,
            payload.source_url,
            payload.notes,
        )
        return {"id": link_id}
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.delete("/{link_id}")
def delete(link_id: int) -> dict:
    if not scs.delete_link(link_id):
        raise HTTPException(status_code=404, detail="Not found")
    return {"deleted": link_id}
