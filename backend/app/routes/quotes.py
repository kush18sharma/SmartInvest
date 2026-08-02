from __future__ import annotations

from fastapi import APIRouter, HTTPException, Query

from app.services import yfinance_service as yfs
from app.services.yfinance_service import (
    TickerNotFoundError,
    UpstreamUnavailableError,
)

router = APIRouter(prefix="/api/quote", tags=["quotes"])


# IMPORTANT: this route must be declared BEFORE `/{symbol}` so FastAPI's
# longest-prefix-first matching doesn't treat "batch" as a symbol named "batch".
@router.get("/batch")
def batch_quotes(symbols: str = Query(..., max_length=2000)) -> dict:
    """
    Lightweight quote fan-out used by the Dependencies panel to badge
    each node with its 1-day change. Returns a `{symbol: payload | null}`
    map; failures are reported as null per-symbol so a single bad ticker
    can't take down the whole graph. Capped at 50 tickers per call to
    bound work; the underlying yfinance service caches per-symbol so
    repeated calls for the same ticker are cheap.
    """
    syms = [s.strip().upper() for s in symbols.split(",") if s.strip()]
    if not syms:
        raise HTTPException(status_code=400, detail="symbols cannot be empty")
    if len(syms) > 50:
        raise HTTPException(status_code=400, detail="max 50 symbols per batch")
    # Deduplicate while preserving order (keeps the response stable for clients).
    seen: set[str] = set()
    deduped: list[str] = []
    for s in syms:
        if s in seen:
            continue
        seen.add(s)
        deduped.append(s)

    out: dict[str, dict | None] = {}
    for s in deduped:
        try:
            q = yfs.get_quote(s)
            out[s] = {
                "symbol": q.get("symbol", s),
                "last": q.get("last"),
                "change": q.get("change"),
                "change_pct": q.get("change_pct"),
                "currency": q.get("currency"),
            }
        except (TickerNotFoundError, UpstreamUnavailableError, ValueError):
            out[s] = None
        except Exception:
            # Defensive: never let a single ticker explosion kill the batch.
            out[s] = None
    return out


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
