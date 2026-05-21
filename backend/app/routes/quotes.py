from __future__ import annotations

from fastapi import APIRouter, HTTPException, Query

from app.services import yfinance_service as yfs
from app.services.yfinance_service import (
    TickerNotFoundError,
    UpstreamUnavailableError,
)

router = APIRouter(prefix="/api/quote", tags=["quotes"])


@router.get("/{symbol}")
def quote(symbol: str) -> dict:
    try:
        return yfs.get_quote(symbol)
    except TickerNotFoundError as e:
        raise HTTPException(
            status_code=404,
            detail={
                "message": str(e),
                "symbol": e.symbol,
                "suggestions": e.suggestions,
                "kind": "not_found",
            },
        )
    except UpstreamUnavailableError as e:
        raise HTTPException(
            status_code=503,
            detail={
                "message": str(e),
                "symbol": e.symbol,
                "kind": "upstream_unavailable",
            },
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.get("/{symbol}/history")
def history(
    symbol: str,
    period: str = Query("1y"),
    interval: str = Query("1d"),
) -> dict:
    try:
        bars = yfs.get_history(symbol, period=period, interval=interval)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    return {"symbol": symbol.upper(), "period": period, "interval": interval, "bars": bars}


@router.get("/{symbol}/dividends")
def dividends(symbol: str) -> dict:
    try:
        return {"symbol": symbol.upper(), "dividends": yfs.get_dividends(symbol)}
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.get("")
def search(q: str = Query(min_length=1, max_length=40), limit: int = 10) -> dict:
    if limit < 1 or limit > 25:
        raise HTTPException(status_code=400, detail="limit must be 1-25")
    return {"query": q, "results": yfs.search_symbols(q, limit=limit)}
