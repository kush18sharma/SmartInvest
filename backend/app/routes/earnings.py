from __future__ import annotations

from fastapi import APIRouter, HTTPException, Query

from app.services import earnings_service as es

router = APIRouter(prefix="/api/earnings", tags=["earnings"])


@router.get("/calendar")
def calendar(days: int = Query(30, ge=1, le=365)) -> dict:
    try:
        return es.get_calendar(days_ahead=days)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
