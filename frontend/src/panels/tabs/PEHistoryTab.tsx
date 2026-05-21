import { useEffect, useState } from "react";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
} from "recharts";
import { api, type PEHistoryResponse } from "../../lib/api";
import { fmtNum } from "../../lib/format";

interface Props {
  symbol: string;
}

const PERIODS: { key: "1y" | "2y" | "5y" | "10y" | "max"; label: string }[] = [
  { key: "1y", label: "1Y" },
  { key: "2y", label: "2Y" },
  { key: "5y", label: "5Y" },
  { key: "10y", label: "10Y" },
  { key: "max", label: "MAX" },
];

export function PEHistoryTab({ symbol }: Props) {
  const [data, setData] = useState<PEHistoryResponse | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [period, setPeriod] = useState<"1y" | "2y" | "5y" | "10y" | "max">("5y");

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setErr(null);
    api.fundamentals
      .peHistory(symbol, period)
      .then((r) => !cancelled && setData(r))
      .catch((e) => !cancelled && setErr((e as Error).message))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [symbol, period]);

  if (loading) return <div className="p-3 text-xs text-terminal-dim">loading P/E history…</div>;
  if (err) return <div className="p-3 text-xs text-terminal-red">{err}</div>;
  if (!data) return null;

  if (data.message) {
    return <div className="p-3 text-xs text-terminal-amber">{data.message}</div>;
  }

  const hasStats = data.stats && "current_pe" in data.stats;
  const s = hasStats ? data.stats : null;

  // Color band for "cheap vs expensive" based on percentile.
  const percentileColor = (pct: number | undefined): string => {
    if (pct === undefined) return "text-terminal-text";
    if (pct < 25) return "text-terminal-green";
    if (pct > 75) return "text-terminal-red";
    return "text-terminal-amber";
  };

  return (
    <div className="p-2 text-xs h-full flex flex-col">
      <div className="flex justify-between items-center mb-2">
        <div className="flex gap-1">
          {PERIODS.map((p) => (
            <button
              key={p.key}
              onClick={() => setPeriod(p.key)}
              className={`btn px-2 py-0.5 text-[11px] ${
                period === p.key ? "border-terminal-amber text-terminal-amber" : ""
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
        <div className="text-[10px] text-terminal-dim">
          {data.series.length} daily samples • TTM EPS from yfinance quarterlies
        </div>
      </div>

      {s && (
        <div className="grid grid-cols-6 gap-2 mb-2 text-[11px]">
          <Stat label="Current" value={fmtNum(s.current_pe)} valueClass={percentileColor(s.current_percentile)} />
          <Stat label="Median" value={fmtNum(s.median_pe)} />
          <Stat label="25th–75th" value={`${fmtNum(s.p25_pe)} – ${fmtNum(s.p75_pe)}`} />
          <Stat label="Range" value={`${fmtNum(s.min_pe)} – ${fmtNum(s.max_pe)}`} />
          <Stat
            label="Percentile"
            value={`${s.current_percentile.toFixed(0)}th`}
            valueClass={percentileColor(s.current_percentile)}
          />
          <Stat label="Verdict" value={verdict(s.current_percentile)} valueClass={percentileColor(s.current_percentile)} />
        </div>
      )}

      <div className="flex-1 min-h-[200px]">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data.series} margin={{ top: 6, right: 10, bottom: 16, left: 6 }}>
            <CartesianGrid strokeDasharray="2 4" stroke="#2a2a2a" />
            <XAxis
              dataKey="date"
              tick={{ fontSize: 10, fill: "#777" }}
              tickFormatter={(v) => String(v).slice(0, 7)}
              minTickGap={40}
              stroke="#444"
            />
            <YAxis
              tick={{ fontSize: 10, fill: "#777" }}
              stroke="#444"
              width={42}
              tickFormatter={(v) => Number(v).toFixed(0)}
            />
            <Tooltip
              contentStyle={{
                background: "#0a0a0a",
                border: "1px solid #2a2a2a",
                fontSize: "11px",
              }}
              labelStyle={{ color: "#ffb000" }}
              formatter={(v: unknown, name: unknown) => {
                if (typeof v === "number") return [v.toFixed(2), String(name)];
                return [String(v), String(name)];
              }}
            />
            <Line type="monotone" dataKey="pe" stroke="#33b1ff" strokeWidth={1.2} dot={false} name="P/E" />
            {s && (
              <>
                <ReferenceLine
                  y={s.median_pe}
                  stroke="#ffb000"
                  strokeDasharray="4 4"
                  label={{ value: "Median", position: "right", fill: "#ffb000", fontSize: 9 }}
                />
                <ReferenceLine y={s.p25_pe} stroke="#00ff8855" strokeDasharray="2 2" />
                <ReferenceLine y={s.p75_pe} stroke="#ff665555" strokeDasharray="2 2" />
                <ReferenceLine
                  y={s.current_pe}
                  stroke="#a78bfa"
                  strokeDasharray="4 2"
                  label={{ value: "Now", position: "left", fill: "#a78bfa", fontSize: 9 }}
                />
              </>
            )}
          </LineChart>
        </ResponsiveContainer>
      </div>

      <div className="text-[10px] text-terminal-dim mt-1">
        Note: TTM EPS reconstructed from quarterly diluted EPS. Periods with negative EPS or P/E &gt; 1000 are excluded.
      </div>
    </div>
  );
}

function Stat({
  label,
  value,
  valueClass = "",
}: {
  label: string;
  value: string;
  valueClass?: string;
}) {
  return (
    <div className="border border-terminal-border p-1.5 rounded-sm">
      <div className="text-[9px] uppercase text-terminal-dim tracking-wider">{label}</div>
      <div className={`num ${valueClass}`}>{value}</div>
    </div>
  );
}

function verdict(pct: number | undefined): string {
  if (pct === undefined) return "—";
  if (pct < 10) return "Very cheap";
  if (pct < 25) return "Cheap";
  if (pct < 50) return "Below avg";
  if (pct < 75) return "Above avg";
  if (pct < 90) return "Expensive";
  return "Very expensive";
}
