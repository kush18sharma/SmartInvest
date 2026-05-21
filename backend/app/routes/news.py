from __future__ import annotations

from fastapi import APIRouter, Query

from app.services import news_service as ns

router = APIRouter(prefix="/api/news", tags=["news"])


@router.get("")
def market_news(region: str = Query("US"), limit: int = Query(20, ge=1, le=50)) -> dict:
    return {"region": region, "items": ns.get_market_news(region=region, limit=limit)}


@router.get("/{symbol}")
def ticker_news(symbol: str, limit: int = Query(20, ge=1, le=50)) -> dict:
    return {"symbol": symbol.upper(), "items": ns.get_combined_news(symbol, limit=limit)}
