from __future__ import annotations

from typing import Any

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from app.services import screener_service as ss

router = APIRouter(prefix="/api/screener", tags=["screener"])


class FilterIn(BaseModel):
    column: str = Field(min_length=1, max_length=40)
    op: str = Field(min_length=1, max_length=2)
    value: float


class ScreenIn(BaseModel):
    filters: list[FilterIn] = []
    universe: str = "ALL"
    limit: int = Field(default=100, ge=1, le=1000)
    sort_by: str | None = None
    sort_dir: str = "desc"


class SaveScreenIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    universe: str = "ALL"
    filters: list[FilterIn]


@router.post("/run")
def run_screen(payload: ScreenIn) -> dict:
    try:
        rows = ss.run_screen(
            filters=[f.model_dump() for f in payload.filters],
            universe=payload.universe,
            limit=payload.limit,
            sort_by=payload.sort_by,
            sort_dir=payload.sort_dir,
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    return {"results": rows, "count": len(rows)}


@router.post("/load-universe")
def load_universe(universe: str = "ALL") -> dict:
    return ss.load_universe(name=universe)


@router.get("/saved")
def saved() -> dict:
    return {"screens": ss.list_saved_screens()}


@router.post("/saved")
def save(payload: SaveScreenIn) -> dict:
    sid = ss.save_screen(
        payload.name,
        [f.model_dump() for f in payload.filters],
        payload.universe,
    )
    return {"id": sid}


@router.delete("/saved/{screen_id}")
def delete_saved(screen_id: int) -> dict:
    if not ss.delete_saved_screen(screen_id):
        raise HTTPException(status_code=404, detail="Not found")
    return {"deleted": screen_id}


@router.get("/prebuilt")
def prebuilt() -> dict:
    return {"screens": ss.PREBUILT_SCREENS}


@router.get("/universes")
def universes() -> dict:
    return {"universes": ss.list_universes()}
