import { useEffect, useState } from "react";
import { type Quote } from "../lib/api";
import { fmtNum, fmtCompact, fmtPct, colorClass } from "../lib/format";

interface Props {
  symbol: string;
  onSelect?: (sym: string) => void;
}

interface QuoteError {
  message: string;
  suggestions: string[];
  kind: "not_found" | "upstream_unavailable" | "other";
}

async function fetchQuote(symbol: string): Promise<Quote> {
  const res = await fetch(`/api/quote/${encodeURIComponent(symbol)}`);
  if (!res.ok) {
    let detail: any = null;
    try {
      const body = await res.json();
      detail = body?.detail;
    } catch {
      /* ignore */
    }
    if (detail && typeof detail === "object") {
      const err = new Error(detail.message || `${res.status}`) as Error & QuoteError;
      err.suggestions = Array.isArray(detail.suggestions) ? detail.suggestions : [];
      err.kind = detail.kind || (res.status === 503 ? "upstream_unavailable" : "other");
      throw err;
    }
    throw new Error(typeof detail === "string" ? detail : `${res.status} ${res.statusText}`);
  }
  return res.json();
}

export function QuotePanel({ symbol, onSelect }: Props) {
  const [q, setQ] = useState<Quote | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [errKind, setErrKind] = useState<QuoteError["kind"] | null>(null);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setErr(null);
    setErrKind(null);
    setSuggestions([]);
    setQ(null);

    const load = (silent = false) =>
      fetchQuote(symbol)
        .then((r) => {
          if (cancelled) return;
          setQ(r);
          setErr(null);
          setErrKind(null);
          setSuggestions([]);
        })
        .catch((e) => {
          if (cancelled) return;
          if (silent && q) return;
          setErr(e.message);
          setErrKind((e as Error & QuoteError).kind || "other");
          setSuggestions((e as Error & QuoteError).suggestions || []);
        });

    load().finally(() => !cancelled && setLoading(false));
    const t = setInterval(() => load(true), 60_000);
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, [symbol]);

  return (
    <div className="panel flex flex-col">
      <div className="panel-header">
        <span>Quote</span>
        {loading && <span className="text-terminal-amber">…</span>}
      </div>
      <div className="p-2 text-xs">
        {err && (
          <div className="mb-2">
            <div className={errKind === "upstream_unavailable" ? "text-terminal-amber" : "text-terminal-red"}>
              {err}
            </div>
            {errKind === "upstream_unavailable" && (
              <div className="mt-2 flex items-center gap-2 text-[11px]">
                <span className="text-terminal-dim">Yahoo Finance is rate-limiting or temporarily down.</span>
                <button
                  onClick={() => onSelect?.(symbol)}
                  className="btn-amber text-[11px]"
                  title="Retry"
                >
                  Retry
                </button>
              </div>
            )}
            {errKind === "not_found" && suggestions.length > 0 && (
              <div className="mt-2 flex items-center gap-2">
                <span className="text-terminal-dim">Try:</span>
                {suggestions.map((s) => (
                  <button
                    key={s}
                    onClick={() => onSelect?.(s)}
                    className="btn-amber text-[11px]"
                    title={`Switch to ${s}`}
                  >
                    {s}
                  </button>
                ))}
              </div>
            )}
            {errKind === "not_found" && !suggestions.length && (
              <div className="mt-2 text-terminal-dim text-[11px]">
                For Indian stocks, append <span className="text-terminal-amber">.NS</span>{" "}
                (NSE) or <span className="text-terminal-amber">.BO</span> (BSE) — e.g.{" "}
                <code>RELIANCE.NS</code>, <code>INFY.NS</code>.
              </div>
            )}
          </div>
        )}
        {q && (
          <>
            <div className="mb-2">
              <div className="text-terminal-amber font-bold text-sm">{q.symbol}</div>
              <div className="text-terminal-dim text-[11px] truncate">{q.name}</div>
            </div>
            <div className="flex items-baseline gap-2 mb-2">
              <span className="text-2xl font-bold num">{fmtNum(q.last, 2)}</span>
              <span className={`text-sm ${colorClass(q.change)} num`}>
                {q.change !== null ? (q.change >= 0 ? "+" : "") + q.change.toFixed(2) : "—"}
              </span>
              <span className={`text-sm ${colorClass(q.change_pct)} num`}>
                {fmtPct(q.change_pct)}
              </span>
              <span className="text-[10px] text-terminal-dim">{q.currency}</span>
            </div>
            <Row label="Prev Close" value={fmtNum(q.previous_close)} />
            <Row label="Day Range" value={`${fmtNum(q.day_low)} — ${fmtNum(q.day_high)}`} />
            <Row label="52w Range" value={`${fmtNum(q.year_low)} — ${fmtNum(q.year_high)}`} />
            <Row label="Volume" value={fmtCompact(q.volume)} />
            <Row label="Mkt Cap" value={fmtCompact(q.market_cap)} />
            <Row label="P/E" value={fmtNum(q.pe)} />
            <Row label="P/B" value={fmtNum(q.pb)} />
            <Row
              label="Div Yield"
              value={q.dividend_yield !== null ? `${(q.dividend_yield * 100).toFixed(2)}%` : "—"}
            />
            <Row label="Sector" value={q.sector || "—"} />
            <Row label="Industry" value={q.industry || "—"} />
          </>
        )}
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between border-b border-terminal-border py-0.5">
      <span className="text-terminal-dim">{label}</span>
      <span className="num">{value}</span>
    </div>
  );
}
