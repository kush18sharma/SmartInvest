from __future__ import annotations

from fastapi import APIRouter, HTTPException, Query

from app.services import peers_service as ps

router = APIRouter(prefix="/api/peers", tags=["peers"])


@router.get("/{symbol}")
def peers(
    symbol: str,
    sector: str | None = Query(default=None, max_length=80),
    limit: int = Query(default=10, ge=1, le=50),
    sort_by: str = Query(default="market_cap"),
    sort_dir: str = Query(default="desc", pattern="^(asc|desc|ASC|DESC)$"),
) -> dict:
    try:
        return ps.get_peers(
            symbol,
            sector=sector,
            limit=limit,
            sort_by=sort_by,
            sort_dir=sort_dir,
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
