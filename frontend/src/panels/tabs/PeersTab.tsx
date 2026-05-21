import { useEffect, useState } from "react";
import { api, type PeerRow, type PeersResponse } from "../../lib/api";
import { fmtCompact, fmtNum } from "../../lib/format";

interface Props {
  symbol: string;
}

const COL_LABELS: Record<string, { label: string; fmt: "num" | "pct" | "compact" }> = {
  market_cap: { label: "Mkt Cap", fmt: "compact" },
  pe: { label: "P/E", fmt: "num" },
  pb: { label: "P/B", fmt: "num" },
  ps: { label: "P/S", fmt: "num" },
  ev_ebitda: { label: "EV/EBITDA", fmt: "num" },
  roe: { label: "ROE", fmt: "pct" },
  debt_equity: { label: "D/E", fmt: "num" },
  current_ratio: { label: "Curr Ratio", fmt: "num" },
  fcf_yield: { label: "FCF Yield", fmt: "pct" },
  dividend_yield: { label: "Div Yield", fmt: "pct" },
  payout_ratio: { label: "Payout", fmt: "pct" },
  rev_growth_5y: { label: "Rev Growth", fmt: "pct" },
  eps_growth_5y: { label: "EPS Growth", fmt: "pct" },
};

// "Lower is better" for valuation multiples; "higher is better" for quality / yield.
// Used to decide green / red coloring when comparing each peer cell to sector median.
const LOWER_IS_BETTER = new Set([
  "pe",
  "pb",
  "ps",
  "ev_ebitda",
  "debt_equity",
  "payout_ratio",
]);
const HIGHER_IS_BETTER = new Set([
  "roe",
  "current_ratio",
  "fcf_yield",
  "dividend_yield",
  "rev_growth_5y",
  "eps_growth_5y",
]);

function formatCell(v: number | null | undefined, fmt: "num" | "pct" | "compact"): string {
  if (v === null || v === undefined || Number.isNaN(v)) return "—";
  if (fmt === "compact") return fmtCompact(v);
  if (fmt === "pct") return `${(v * 100).toFixed(2)}%`;
  return fmtNum(v);
}

function vsMedianClass(
  col: string,
  value: number | null | undefined,
  median: number | null | undefined
): string {
  if (value === null || value === undefined || median === null || median === undefined) {
    return "";
  }
  if (LOWER_IS_BETTER.has(col)) {
    if (value < median) return "text-terminal-green";
    if (value > median) return "text-terminal-red";
  } else if (HIGHER_IS_BETTER.has(col)) {
    if (value > median) return "text-terminal-green";
    if (value < median) return "text-terminal-red";
  }
  return "";
}

export function PeersTab({ symbol }: Props) {
  const [data, setData] = useState<PeersResponse | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [sortBy, setSortBy] = useState("market_cap");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setErr(null);
    api.peers
      .get(symbol, 10, sortBy, sortDir)
      .then((r) => !cancelled && setData(r))
      .catch((e) => !cancelled && setErr((e as Error).message))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [symbol, sortBy, sortDir]);

  if (loading) {
    return <div className="p-3 text-xs text-terminal-dim">loading peers…</div>;
  }
  if (err) return <div className="p-3 text-xs text-terminal-red">{err}</div>;
  if (!data) return null;

  if (data.message) {
    return <div className="p-3 text-xs text-terminal-amber">{data.message}</div>;
  }
  if (data.peers.length === 0) {
    return (
      <div className="p-3 text-xs text-terminal-dim">
        No peers found in sector "{data.sector}". Try Screener → Load Universe to populate fundamentals.
      </div>
    );
  }

  function onColClick(col: string) {
    if (sortBy === col) {
      setSortDir(sortDir === "desc" ? "asc" : "desc");
    } else {
      setSortBy(col);
      setSortDir("desc");
    }
  }

  return (
    <div className="p-2 text-xs">
      <div className="flex justify-between items-center mb-2">
        <div>
          <span className="text-terminal-dim">Sector:</span>{" "}
          <span className="text-terminal-amber">{data.sector || "—"}</span>{" "}
          <span className="text-terminal-dim">• {data.peers.length} peers</span>
        </div>
        <div className="text-[10px] text-terminal-dim">
          Click any column header to sort • Green = better than median
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="text-xs w-full border-collapse">
          <thead>
            <tr className="text-terminal-dim border-b border-terminal-border sticky top-0 bg-terminal-panelAlt">
              <th className="text-left py-1 px-2">Symbol</th>
              {Object.entries(COL_LABELS).map(([col, info]) => (
                <th
                  key={col}
                  onClick={() => onColClick(col)}
                  className={`text-right py-1 px-2 cursor-pointer hover:text-terminal-amber ${
                    sortBy === col ? "text-terminal-amber" : ""
                  }`}
                >
                  {info.label}
                  {sortBy === col ? (sortDir === "desc" ? " ↓" : " ↑") : ""}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.peers.map((p: PeerRow) => {
              const isTarget = p.symbol === data.symbol;
              return (
                <tr
                  key={p.symbol}
                  className={`border-b border-terminal-border ${
                    isTarget ? "bg-terminal-border" : "hover:bg-terminal-panelAlt"
                  }`}
                >
                  <td className={`py-1 px-2 font-bold ${isTarget ? "text-terminal-amber" : ""}`}>
                    {p.symbol}
                    {isTarget && <span className="text-[9px] text-terminal-dim ml-1">★</span>}
                  </td>
                  {Object.entries(COL_LABELS).map(([col, info]) => {
                    const v = (p as unknown as Record<string, number | null>)[col];
                    const median = data.medians[col];
                    return (
                      <td
                        key={col}
                        className={`py-1 px-2 text-right num ${vsMedianClass(col, v, median)}`}
                      >
                        {formatCell(v, info.fmt)}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
            <tr className="border-t-2 border-terminal-amber bg-terminal-panelAlt">
              <td className="py-1 px-2 text-terminal-amber font-bold">Median</td>
              {Object.entries(COL_LABELS).map(([col, info]) => (
                <td key={col} className="py-1 px-2 text-right num text-terminal-amber">
                  {formatCell(data.medians[col], info.fmt)}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}
