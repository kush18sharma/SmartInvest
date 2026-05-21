from __future__ import annotations

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from app.db import sqlite as sql
from app.services import yfinance_service as yfs
from app.utils.symbols import normalize

router = APIRouter(prefix="/api/watchlist", tags=["watchlist"])


class WatchlistItemIn(BaseModel):
    symbol: str = Field(min_length=1, max_length=20)
    note: str = Field(default="", max_length=500)


@router.get("")
def list_items() -> dict:
    with sql.connection() as conn:
        rows = conn.execute(
            "SELECT id, symbol, note, sort_order, created_at "
            "FROM watchlist ORDER BY sort_order, id"
        ).fetchall()
    items = [dict(r) for r in rows]
    # Enrich with quotes
    enriched = []
    for it in items:
        try:
            q = yfs.get_quote(it["symbol"])
        except Exception:
            q = {}
        enriched.append({
            **it,
            "name": q.get("name"),
            "last": q.get("last"),
            "change": q.get("change"),
            "change_pct": q.get("change_pct"),
            "volume": q.get("volume"),
            "currency": q.get("currency"),
            "market_cap": q.get("market_cap"),
            "sector": q.get("sector"),
        })
    return {"items": enriched}


@router.post("")
def add_item(payload: WatchlistItemIn) -> dict:
    try:
        sym = normalize(payload.symbol)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    with sql.connection() as conn:
        try:
            c = conn.execute(
                "INSERT INTO watchlist (symbol, note) VALUES (?, ?)",
                (sym, payload.note),
            )
            return {"id": c.lastrowid, "symbol": sym}
        except Exception as e:
            raise HTTPException(status_code=409, detail=f"Already in watchlist or error: {e}")


@router.delete("/{item_id}")
def remove_item(item_id: int) -> dict:
    with sql.connection() as conn:
        c = conn.execute("DELETE FROM watchlist WHERE id = ?", (item_id,))
        if c.rowcount == 0:
            raise HTTPException(status_code=404, detail="Not found")
    return {"deleted": item_id}
