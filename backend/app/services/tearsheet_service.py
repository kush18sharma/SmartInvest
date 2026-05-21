"""Generate a one-page research tear-sheet PDF for a ticker.

Pulls cached data from existing services so this is just a presentation layer.
Returns bytes so the route can stream as application/pdf.
"""
from __future__ import annotations

import logging
from datetime import datetime
from io import BytesIO
from typing import Any

from reportlab.lib import colors
from reportlab.lib.pagesizes import LETTER
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import inch
from reportlab.platypus import (
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)

from app.services import analytics_service as ana
from app.services import historical_pe_service as hpe
from app.services import notes_service as notes
from app.services import peers_service as peers
from app.services import yfinance_service as yfs
from app.utils.symbols import display_currency, normalize

log = logging.getLogger(__name__)


def _fmt_num(v: Any, digits: int = 2) -> str:
    try:
        if v is None:
            return "—"
        f = float(v)
        if f != f:
            return "—"
        return f"{f:,.{digits}f}"
    except (TypeError, ValueError):
        return "—"


def _fmt_pct(v: Any) -> str:
    try:
        if v is None:
            return "—"
        return f"{float(v) * 100:.2f}%"
    except (TypeError, ValueError):
        return "—"


def _fmt_compact(v: Any) -> str:
    try:
        if v is None:
            return "—"
        f = float(v)
        if abs(f) >= 1e12:
            return f"{f / 1e12:.2f}T"
        if abs(f) >= 1e9:
            return f"{f / 1e9:.2f}B"
        if abs(f) >= 1e6:
            return f"{f / 1e6:.2f}M"
        if abs(f) >= 1e3:
            return f"{f / 1e3:.2f}K"
        return f"{f:.2f}"
    except (TypeError, ValueError):
        return "—"


def _safe_get(call):
    """Call a function returning empty dict on failure (PDF generation is best-effort)."""
    try:
        return call()
    except Exception as e:
        log.warning("tearsheet fallback: %s", e)
        return {}


def generate_pdf(symbol: str) -> bytes:
    """Render a tear-sheet PDF and return bytes."""
    sym = normalize(symbol)
    currency = display_currency(sym)

    quote = _safe_get(lambda: yfs.get_quote(sym))
    ratios = _safe_get(lambda: ana.get_key_ratios(sym))
    quality = _safe_get(lambda: ana.get_quality_flags(sym))
    valuation = _safe_get(lambda: ana.get_valuation(sym))
    pe_hist = _safe_get(lambda: hpe.get_historical_pe(sym, years=8))
    peer_data = _safe_get(lambda: peers.get_peers(sym, limit=6))
    note_rows = _safe_get(lambda: notes.list_notes(sym)) or []

    buf = BytesIO()
    doc = SimpleDocTemplate(
        buf,
        pagesize=LETTER,
        leftMargin=0.5 * inch,
        rightMargin=0.5 * inch,
        topMargin=0.45 * inch,
        bottomMargin=0.45 * inch,
        title=f"{sym} Tear-Sheet",
        author="Personal Terminal",
    )

    styles = getSampleStyleSheet()
    body_style = styles["BodyText"]
    h1 = ParagraphStyle(
        "h1", parent=styles["Heading1"], fontSize=18, textColor=colors.HexColor("#222"),
        spaceAfter=4,
    )
    h2 = ParagraphStyle(
        "h2", parent=styles["Heading2"], fontSize=11, textColor=colors.HexColor("#a86200"),
        spaceAfter=2, spaceBefore=8,
    )
    small = ParagraphStyle("small", parent=body_style, fontSize=8, leading=10)

    story: list = []

    # Header
    name = quote.get("name") or sym
    story.append(Paragraph(f"{sym} — {name}", h1))
    story.append(Paragraph(
        f"Sector: {ratios.get('sector') or '—'} | Industry: {ratios.get('industry') or '—'} | "
        f"Currency: {currency} | Generated: {datetime.utcnow().strftime('%Y-%m-%d %H:%M UTC')}",
        small,
    ))

    # Snapshot
    story.append(Paragraph("Price Snapshot", h2))
    snap_rows = [
        ["Last", _fmt_num(quote.get("last")), "Mkt Cap", _fmt_compact(quote.get("market_cap"))],
        ["Prev Close", _fmt_num(quote.get("previous_close")), "52w High", _fmt_num(quote.get("year_high"))],
        [
            "Day Change",
            f"{_fmt_num(quote.get('change'))} ({_fmt_num(quote.get('change_pct'))}%)",
            "52w Low",
            _fmt_num(quote.get("year_low")),
        ],
        ["Volume", _fmt_compact(quote.get("volume")), "Beta", _fmt_num(yfs.get_info(sym).get("beta"))],
    ]
    t = Table(snap_rows, colWidths=[1.1 * inch, 1.4 * inch, 1.1 * inch, 1.4 * inch])
    t.setStyle(TableStyle([
        ("FONTSIZE", (0, 0), (-1, -1), 9),
        ("TEXTCOLOR", (0, 0), (0, -1), colors.HexColor("#555")),
        ("TEXTCOLOR", (2, 0), (2, -1), colors.HexColor("#555")),
        ("ALIGN", (1, 0), (1, -1), "RIGHT"),
        ("ALIGN", (3, 0), (3, -1), "RIGHT"),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
    ]))
    story.append(t)

    # Ratios
    story.append(Paragraph("Key Ratios", h2))
    rratio_rows = [
        ["P/E", _fmt_num(ratios.get("pe")), "ROE", _fmt_pct(ratios.get("roe"))],
        ["Fwd P/E", _fmt_num(ratios.get("forward_pe")), "ROA", _fmt_pct(ratios.get("roa"))],
        ["P/B", _fmt_num(ratios.get("pb")), "Op Margin", _fmt_pct(ratios.get("operating_margin"))],
        ["P/S", _fmt_num(ratios.get("ps")), "Profit Margin", _fmt_pct(ratios.get("profit_margin"))],
        ["EV/EBITDA", _fmt_num(ratios.get("ev_ebitda")), "Div Yield", _fmt_pct(ratios.get("dividend_yield"))],
        ["Debt/Equity", _fmt_num(ratios.get("debt_equity")), "Payout", _fmt_pct(ratios.get("payout_ratio"))],
        ["Current Ratio", _fmt_num(ratios.get("current_ratio")), "EPS (TTM)", _fmt_num(ratios.get("eps_ttm"))],
    ]
    t = Table(rratio_rows, colWidths=[1.1 * inch, 1.4 * inch, 1.1 * inch, 1.4 * inch])
    t.setStyle(TableStyle([
        ("FONTSIZE", (0, 0), (-1, -1), 9),
        ("TEXTCOLOR", (0, 0), (0, -1), colors.HexColor("#555")),
        ("TEXTCOLOR", (2, 0), (2, -1), colors.HexColor("#555")),
        ("ALIGN", (1, 0), (1, -1), "RIGHT"),
        ("ALIGN", (3, 0), (3, -1), "RIGHT"),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
    ]))
    story.append(t)

    # Valuation
    story.append(Paragraph("Valuation", h2))
    val_rows = [
        ["Current Price", _fmt_num(valuation.get("current_price"))],
        ["DCF Fair Value", _fmt_num(valuation.get("dcf"))],
        ["Graham Number", _fmt_num(valuation.get("graham_number"))],
        ["Current P/E", _fmt_num(pe_hist.get("current_pe"))],
        [f"{pe_hist.get('years', 8)}y Median P/E", _fmt_num(pe_hist.get("median_pe"))],
        [f"{pe_hist.get('years', 8)}y P/E Range", f"{_fmt_num(pe_hist.get('min_pe'))} – {_fmt_num(pe_hist.get('max_pe'))}"],
    ]
    t = Table(val_rows, colWidths=[2 * inch, 2 * inch])
    t.setStyle(TableStyle([
        ("FONTSIZE", (0, 0), (-1, -1), 9),
        ("TEXTCOLOR", (0, 0), (0, -1), colors.HexColor("#555")),
        ("ALIGN", (1, 0), (1, -1), "RIGHT"),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
    ]))
    story.append(t)

    # Quality flags
    story.append(Paragraph("Quality Flags", h2))
    flags = quality.get("flags") or []
    if not flags:
        story.append(Paragraph("No quality data available.", small))
    else:
        for f in flags[:10]:
            color = {
                "good": colors.HexColor("#1a7f1a"),
                "bad": colors.HexColor("#a01010"),
                "warning": colors.HexColor("#a86200"),
            }.get(f.get("level", "warning"), colors.black)
            marker = "✓" if f.get("level") == "good" else "✗" if f.get("level") == "bad" else "!"
            line = (
                f'<font color="{color.hexval()}"><b>{marker} {f.get("label", "")}</b></font>'
                f' &nbsp;<i>{f.get("detail", "")}</i>'
            )
            story.append(Paragraph(line, small))

    # Peers
    if peer_data and peer_data.get("peers"):
        story.append(Paragraph(f"Sector Peers — {peer_data.get('sector') or '—'}", h2))
        peer_header = ["Symbol", "Mkt Cap", "P/E", "P/B", "ROE", "D/E", "Div Yld"]
        peer_rows: list[list[str]] = [peer_header]
        for p in peer_data["peers"][:6]:
            peer_rows.append([
                p.get("symbol", ""),
                _fmt_compact(p.get("market_cap")),
                _fmt_num(p.get("pe")),
                _fmt_num(p.get("pb")),
                _fmt_pct(p.get("roe")),
                _fmt_num(p.get("debt_equity")),
                _fmt_pct(p.get("dividend_yield")),
            ])
        t = Table(peer_rows, colWidths=[1.0 * inch, 1.0 * inch, 0.7 * inch, 0.7 * inch, 0.8 * inch, 0.8 * inch, 0.8 * inch])
        t.setStyle(TableStyle([
            ("FONTSIZE", (0, 0), (-1, -1), 8),
            ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#f0e9d6")),
            ("TEXTCOLOR", (0, 0), (-1, 0), colors.HexColor("#555")),
            ("GRID", (0, 0), (-1, -1), 0.25, colors.HexColor("#cccccc")),
            ("ALIGN", (1, 1), (-1, -1), "RIGHT"),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
            ("BACKGROUND", (0, 1), (-1, 1), colors.HexColor("#fff8e0")),
        ]))
        story.append(t)

    # Research notes (latest 3)
    if note_rows:
        story.append(Paragraph("Research Journal (latest 3)", h2))
        for n in note_rows[:3]:
            body_txt = (n.get("body") or "").replace("\n", "<br/>")
            # Cap each note body to keep one-pager
            if len(body_txt) > 600:
                body_txt = body_txt[:600] + " …"
            story.append(Paragraph(
                f'<b>{n.get("created_at", "")}</b> &nbsp;<i>{n.get("tags") or ""}</i><br/>{body_txt}',
                small,
            ))
            story.append(Spacer(1, 4))

    # Disclaimer
    story.append(Spacer(1, 12))
    story.append(Paragraph(
        "Personal research tool. Not investment advice. Data sourced from yfinance "
        "and optional Alpha Vantage. End-of-day or 15-min delayed.",
        ParagraphStyle("foot", parent=small, textColor=colors.HexColor("#888")),
    ))

    doc.build(story)
    return buf.getvalue()
