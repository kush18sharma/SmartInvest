from __future__ import annotations

from typing import Any

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from app.services import layout_service as ls

router = APIRouter(prefix="/api/layout", tags=["layout"])


class LayoutIn(BaseModel):
    # dockview owns this shape; see layout_service for why it is not modelled.
    layout: dict[str, Any] = Field(...)


@router.get("")
def read() -> dict:
    return {"layout": ls.get_layout()}


@router.put("")
def write(payload: LayoutIn) -> dict:
    try:
        ls.save_layout(payload.layout)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    return {"ok": True}


@router.delete("")
def reset() -> dict:
    return {"reset": ls.reset_layout()}
