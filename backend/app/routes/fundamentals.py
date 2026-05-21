from __future__ import annotations

from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import Response

from app.services import analytics_service as ana
from app.services import historical_pe_service as hpe
from app.services import peers_service as peers
from app.services import yfinance_service as yfs
from app.utils.symbols import normalize

router = APIRouter(prefix="/api/fundamentals", tags=["fundamentals"])


@router.get("/{symbol}/statements")
def statements(symbol: str) -> dict:
    try:
        return yfs.get_statements(symbol)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.get("/{symbol}/ratios")
def ratios(symbol: str) -> dict:
    try:
        return ana.get_key_ratios(symbol)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.get("/{symbol}/quality")
def quality(symbol: str) -> dict:
    try:
        return ana.get_quality_flags(symbol)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.get("/{symbol}/valuation")
def valuation(
    symbol: str,
    growth_rate: float = Query(0.08, ge=-0.5, le=1.0),
    discount_rate: float = Query(0.10, gt=0.0, le=1.0),
    terminal_growth: float = Query(0.03, ge=0.0, le=0.10),
) -> dict:
    try:
        return ana.get_valuation(
            symbol,
            growth_rate=growth_rate,
            discount_rate=discount_rate,
            terminal_growth=terminal_growth,
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.get("/{symbol}/peers")
def peer_compare(symbol: str, limit: int = Query(10, ge=1, le=50)) -> dict:
    try:
        return peers.get_peers(symbol, limit=limit)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.get("/{symbol}/historical-pe")
def historical_pe(symbol: str, years: int = Query(8, ge=1, le=15)) -> dict:
    try:
        return hpe.get_historical_pe(symbol, years=years)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.get("/{symbol}/tearsheet.pdf")
def tearsheet(symbol: str) -> Response:
    """Generate and download a one-page PDF research tear-sheet."""
    try:
        sym = normalize(symbol)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    try:
        # Imported lazily to keep startup light if reportlab is missing.
        from app.services import tearsheet_service
        pdf_bytes = tearsheet_service.generate_pdf(sym)
    except ImportError:
        raise HTTPException(status_code=503, detail="reportlab not installed; pip install reportlab")
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"PDF generation failed: {e}")
    safe_name = sym.replace("^", "").replace(".", "_")
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'inline; filename="tearsheet_{safe_name}.pdf"',
            "Cache-Control": "no-store",
        },
    )
