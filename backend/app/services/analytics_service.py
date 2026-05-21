"""Compute ratios, quality flags, valuation models from yfinance fundamentals."""
from __future__ import annotations

import logging
from typing import Any

from app.services import yfinance_service as yfs

log = logging.getLogger(__name__)


def _f(v: Any) -> float | None:
    try:
        if v is None:
            return None
        f = float(v)
        if f != f:  # NaN check without importing math
            return None
        return f
    except (TypeError, ValueError):
        return None


def get_key_ratios(symbol: str) -> dict[str, Any]:
    """Pull the canonical set of value-investor ratios from yfinance .info."""
    info = yfs.get_info(symbol)
    return {
        "symbol": symbol.upper(),
        "pe": _f(info.get("trailingPE")),
        "forward_pe": _f(info.get("forwardPE")),
        "pb": _f(info.get("priceToBook")),
        "ps": _f(info.get("priceToSalesTrailing12Months")),
        "ev_ebitda": _f(info.get("enterpriseToEbitda")),
        "peg": _f(info.get("pegRatio")),
        "roe": _f(info.get("returnOnEquity")),
        "roa": _f(info.get("returnOnAssets")),
        "debt_equity": _f(info.get("debtToEquity")),
        "current_ratio": _f(info.get("currentRatio")),
        "quick_ratio": _f(info.get("quickRatio")),
        "gross_margin": _f(info.get("grossMargins")),
        "operating_margin": _f(info.get("operatingMargins")),
        "profit_margin": _f(info.get("profitMargins")),
        "fcf": _f(info.get("freeCashflow")),
        "market_cap": _f(info.get("marketCap")),
        "enterprise_value": _f(info.get("enterpriseValue")),
        "dividend_yield": _f(info.get("dividendYield")),
        "payout_ratio": _f(info.get("payoutRatio")),
        "earnings_growth": _f(info.get("earningsGrowth")),
        "revenue_growth": _f(info.get("revenueGrowth")),
        "book_value": _f(info.get("bookValue")),
        "eps_ttm": _f(info.get("trailingEps")),
        "eps_fwd": _f(info.get("forwardEps")),
        "sector": info.get("sector"),
        "industry": info.get("industry"),
        "currency": info.get("financialCurrency") or info.get("currency"),
    }


def get_quality_flags(symbol: str) -> dict[str, Any]:
    """Heuristic quality checks for value investors."""
    stmt = yfs.get_statements(symbol)
    info = yfs.get_info(symbol)
    divs = yfs.get_dividends(symbol)

    income = stmt.get("income_statement", {})
    cash = stmt.get("cash_flow", {})

    def series(table: dict[str, dict], row: str) -> list[float]:
        out: list[float] = []
        # Sort columns chronologically (older first)
        for col in sorted(table.keys()):
            v = _f(table.get(col, {}).get(row))
            if v is not None:
                out.append(v)
        return out

    eps = series(income, "Diluted EPS") or series(income, "Basic EPS")
    rev = series(income, "Total Revenue")
    fcf = series(cash, "Free Cash Flow")

    eps_consistent = all(x > 0 for x in eps) if eps else None
    eps_growth_5y = None
    if len(eps) >= 2 and eps[0] > 0:
        eps_growth_5y = ((eps[-1] / eps[0]) ** (1 / max(1, len(eps) - 1)) - 1) * 100

    rev_growth_5y = None
    if len(rev) >= 2 and rev[0] > 0:
        rev_growth_5y = ((rev[-1] / rev[0]) ** (1 / max(1, len(rev) - 1)) - 1) * 100

    fcf_positive_years = sum(1 for x in fcf if x > 0)
    fcf_total_years = len(fcf)

    # Dividend continuity
    div_years: set[int] = set()
    for d in divs:
        try:
            div_years.add(int(d["date"][:4]))
        except (ValueError, KeyError):
            continue
    consecutive_div_years = 0
    if div_years:
        cur_year = max(div_years)
        while cur_year in div_years:
            consecutive_div_years += 1
            cur_year -= 1

    debt = _f(info.get("totalDebt"))
    cash_holdings = _f(info.get("totalCash"))
    de = _f(info.get("debtToEquity"))

    flags: list[dict[str, Any]] = []

    def flag(level: str, label: str, detail: str) -> None:
        flags.append({"level": level, "label": label, "detail": detail})

    if eps_consistent is True:
        flag("good", "Consistent profitability", "EPS positive in every reported year")
    elif eps_consistent is False:
        flag("warn", "Inconsistent earnings", "EPS was negative in at least one year")

    if eps_growth_5y is not None:
        if eps_growth_5y > 10:
            flag("good", f"EPS growth {eps_growth_5y:.1f}%/yr", "Strong multi-year EPS CAGR")
        elif eps_growth_5y < 0:
            flag("warn", f"EPS shrinking {eps_growth_5y:.1f}%/yr", "Negative EPS CAGR")

    if fcf_total_years:
        if fcf_positive_years == fcf_total_years:
            flag("good", "FCF positive every year", f"{fcf_positive_years}/{fcf_total_years}")
        elif fcf_positive_years <= fcf_total_years // 2:
            flag("warn", "FCF often negative", f"{fcf_positive_years}/{fcf_total_years} years positive")

    if de is not None:
        if de < 50:
            flag("good", f"Low leverage (D/E {de:.0f})", "Conservative balance sheet")
        elif de > 200:
            flag("bad", f"High leverage (D/E {de:.0f})", "Above 2.0 - risk in downturn")

    if consecutive_div_years >= 10:
        flag("good", f"{consecutive_div_years}y consecutive dividends", "Strong income track record")
    elif consecutive_div_years >= 5:
        flag("good", f"{consecutive_div_years}y of dividends", "Reasonable dividend history")

    if cash_holdings is not None and debt is not None and cash_holdings > debt:
        flag("good", "Net cash position", "Cash exceeds total debt")

    return {
        "symbol": symbol.upper(),
        "eps_history": eps,
        "revenue_history": rev,
        "fcf_history": fcf,
        "eps_growth_5y_pct": eps_growth_5y,
        "rev_growth_5y_pct": rev_growth_5y,
        "fcf_positive_years": fcf_positive_years,
        "fcf_total_years": fcf_total_years,
        "consecutive_dividend_years": consecutive_div_years,
        "flags": flags,
    }


def graham_number(eps: float | None, book_value: float | None) -> float | None:
    """Benjamin Graham fair value formula: sqrt(22.5 * EPS * BVPS)."""
    if eps is None or book_value is None or eps <= 0 or book_value <= 0:
        return None
    return (22.5 * eps * book_value) ** 0.5


def dcf_value(
    fcf_per_share: float,
    growth_rate: float,
    discount_rate: float,
    terminal_growth: float = 0.03,
    years: int = 10,
) -> float | None:
    """Two-stage DCF. Rates as decimals (0.10 = 10%)."""
    if fcf_per_share is None or fcf_per_share <= 0:
        return None
    if discount_rate <= terminal_growth:
        return None
    if years < 1 or years > 50:
        return None

    pv = 0.0
    fcf = fcf_per_share
    for t in range(1, years + 1):
        fcf = fcf * (1 + growth_rate)
        pv += fcf / ((1 + discount_rate) ** t)
    terminal = (fcf * (1 + terminal_growth)) / (discount_rate - terminal_growth)
    pv += terminal / ((1 + discount_rate) ** years)
    return pv


def get_valuation(
    symbol: str,
    growth_rate: float = 0.08,
    discount_rate: float = 0.10,
    terminal_growth: float = 0.03,
) -> dict[str, Any]:
    info = yfs.get_info(symbol)
    eps = _f(info.get("trailingEps"))
    book = _f(info.get("bookValue"))
    fcf = _f(info.get("freeCashflow"))
    shares = _f(info.get("sharesOutstanding"))
    price = _f(info.get("currentPrice")) or _f(info.get("previousClose"))

    fcf_per_share = None
    if fcf is not None and shares and shares > 0:
        fcf_per_share = fcf / shares

    return {
        "symbol": symbol.upper(),
        "current_price": price,
        "eps_ttm": eps,
        "book_value": book,
        "fcf_per_share": fcf_per_share,
        "graham_number": graham_number(eps, book),
        "dcf": dcf_value(
            fcf_per_share or 0,
            growth_rate=growth_rate,
            discount_rate=discount_rate,
            terminal_growth=terminal_growth,
        ) if fcf_per_share else None,
        "assumptions": {
            "growth_rate": growth_rate,
            "discount_rate": discount_rate,
            "terminal_growth": terminal_growth,
        },
    }
