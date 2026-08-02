import { ApiError } from "../lib/api";
import { useQuote } from "../lib/queries";
import { fmtNum, fmtCompact, fmtPct, colorClass } from "../lib/format";

interface Props {
  symbol: string;
  onSelect?: (sym: string) => void;
}

export function QuotePanel({ symbol, onSelect }: Props) {
  const { data: q, error, isFetching, refetch } = useQuote(symbol, {
    refetchInterval: 60_000,
  });

  // A refetch failure keeps the last good quote on screen rather than blanking
  // the panel, so a transient Yahoo outage does not wipe the display.
  const showError = error && !q;
  const apiError = error instanceof ApiError ? error : null;
  const errKind = apiError?.kind ?? (error ? "other" : null);
  const suggestions = apiError?.suggestions ?? [];

  return (
    <div className="panel h-full flex flex-col min-h-0">
      <div className="panel-header">
        <span>Quote</span>
        {isFetching && <span className="text-terminal-amber">…</span>}
      </div>
      <div className="p-2 text-xs flex-1 overflow-y-auto">
        {showError && (
          <div className="mb-2">
            <div className={errKind === "upstream_unavailable" ? "text-terminal-amber" : "text-terminal-red"}>
              {(error as Error).message}
            </div>
            {errKind === "upstream_unavailable" && (
              <div className="mt-2 flex items-center gap-2 text-[11px]">
                <span className="text-terminal-dim">Yahoo Finance is rate-limiting or temporarily down.</span>
                <button
                  onClick={() => refetch()}
                  className="btn-amber text-[11px]"
                  title="Retry"
                  disabled={isFetching}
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
            <div className="flex flex-wrap items-baseline gap-x-2 mb-2">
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
