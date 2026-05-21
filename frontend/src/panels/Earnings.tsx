import { useEffect, useState } from "react";
import { apiExt, type EarningsItem } from "../lib/api-ext";
import { fmtCompact, fmtNum } from "../lib/format";

interface Props {
  onSelect?: (symbol: string) => void;
}

export function Earnings({ onSelect }: Props) {
  const [items, setItems] = useState<EarningsItem[]>([]);
  const [days, setDays] = useState(30);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function load() {
    setLoading(true);
    setErr(null);
    try {
      const r = await apiExt.earnings.calendar(days);
      setItems(r.items);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [days]);

  return (
    <div className="panel h-full flex flex-col">
      <div className="panel-header">
        <span>Earnings Calendar</span>
        <div className="flex items-center gap-2 text-xs">
          <span className="text-terminal-dim">Window:</span>
          {[7, 14, 30, 60, 90].map((d) => (
            <button
              key={d}
              onClick={() => setDays(d)}
              className={`btn ${days === d ? "border-terminal-amber text-terminal-amber" : ""}`}
            >
              {d}d
            </button>
          ))}
          <button onClick={load} className="btn" title="Refresh">↻</button>
        </div>
      </div>
      <div className="flex-1 overflow-auto p-2">
        {loading && <div className="text-xs text-terminal-dim">loading…</div>}
        {err && <div className="text-xs text-terminal-red">{err}</div>}
        {!loading && !err && items.length === 0 && (
          <div className="text-xs text-terminal-dim">
            No upcoming earnings within {days} days for watchlist tickers.
            Add tickers to your watchlist to populate this view.
          </div>
        )}
        {items.length > 0 && (
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="text-terminal-dim border-b border-terminal-border">
                <th className="text-left py-1 px-2">Symbol</th>
                <th className="text-left py-1 px-2">Name</th>
                <th className="text-right py-1 px-2">Date</th>
                <th className="text-right py-1 px-2">Days</th>
                <th className="text-right py-1 px-2">EPS Est</th>
                <th className="text-right py-1 px-2">Rev Est</th>
              </tr>
            </thead>
            <tbody>
              {items.map((it) => (
                <tr
                  key={it.symbol}
                  onClick={() => onSelect?.(it.symbol)}
                  className="border-b border-terminal-border hover:bg-terminal-panelAlt cursor-pointer"
                >
                  <td className="py-1 px-2 font-bold text-terminal-amber">{it.symbol}</td>
                  <td className="py-1 px-2 truncate max-w-[280px]">{it.name || "—"}</td>
                  <td className="py-1 px-2 text-right num">{it.earnings_date || "—"}</td>
                  <td
                    className={`py-1 px-2 text-right num ${
                      (it.days_until ?? 99) <= 7 ? "text-terminal-amber" : ""
                    }`}
                  >
                    {it.days_until ?? "—"}
                  </td>
                  <td className="py-1 px-2 text-right num">{fmtNum(it.eps_estimate)}</td>
                  <td className="py-1 px-2 text-right num">{fmtCompact(it.revenue_estimate)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <div className="mt-2 text-[10px] text-terminal-dim">
          Earnings dates from yfinance. Cached 6h. Click a row to jump to research.
        </div>
      </div>
    </div>
  );
}
