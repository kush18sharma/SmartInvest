import { useEffect, useMemo, useState } from "react";
import { api, type Quality, type Ratios, type Statements, type Valuation } from "../lib/api";
import {
  apiExt,
  type HistoricalPEResponse,
  type NoteRow,
  type PeerRow,
  type PeersResponse,
  type SupplyChainResponse,
  type SupplyLink,
} from "../lib/api-ext";
import { fmtCompact, fmtNum, fmtPct, colorClass } from "../lib/format";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
  ResponsiveContainer,
} from "recharts";

interface Props {
  symbol: string;
  // Optional: lets supply-chain links jump the whole research view to the
  // clicked ticker. If unset, ticker buttons are still rendered but inert.
  onSelect?: (sym: string) => void;
}

type Tab = "ratios" | "statements" | "quality" | "valuation" | "peers" | "history" | "supply" | "notes";

export function Fundamentals({ symbol, onSelect }: Props) {
  const [tab, setTab] = useState<Tab>("ratios");

  return (
    // Fills its grid-row (Terminal.tsx pins this row to 2fr of the column).
    // h-full + min-h-0 keeps the panel at a fixed fraction of column height
    // regardless of which tab is active, and lets the inner overflow-auto
    // scroll when a tab's content (e.g. statements tables) exceeds the row.
    <div className="panel h-full min-h-0 flex flex-col">
      <div className="panel-header">
        <span>
          Fundamentals — {symbol}{" "}
          <a
            href={`/api/fundamentals/${encodeURIComponent(symbol)}/tearsheet.pdf`}
            target="_blank"
            rel="noopener noreferrer"
            className="ml-2 text-[10px] text-terminal-amber hover:underline"
            title="Download research PDF"
          >
            [pdf]
          </a>
        </span>
        <div className="flex gap-0">
          {(["ratios", "statements", "quality", "valuation", "peers", "history", "supply", "notes"] as Tab[]).map((t) => (
            <div
              key={t}
              className={`tab ${tab === t ? "tab-active" : ""}`}
              onClick={() => setTab(t)}
            >
              {t}
            </div>
          ))}
        </div>
      </div>
      <div className="flex-1 overflow-auto">
        {tab === "ratios" && <RatiosTab symbol={symbol} />}
        {tab === "statements" && <StatementsTab symbol={symbol} />}
        {tab === "quality" && <QualityTab symbol={symbol} />}
        {tab === "valuation" && <ValuationTab symbol={symbol} />}
        {tab === "peers" && <PeersTab symbol={symbol} />}
        {tab === "history" && <HistoricalPETab symbol={symbol} />}
        {tab === "supply" && <SupplyTab symbol={symbol} onSelect={onSelect} />}
        {tab === "notes" && <NotesTab symbol={symbol} />}
      </div>
    </div>
  );
}

function RatiosTab({ symbol }: { symbol: string }) {
  const [data, setData] = useState<Ratios | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    setErr(null);
    api.fundamentals.ratios(symbol).then(setData).catch((e) => setErr(e.message));
  }, [symbol]);

  function pillColor(value: number | null, lowGood: number, highBad: number, invert = false) {
    if (value === null) return "text-terminal-dim";
    const v = invert ? -value : value;
    const lo = invert ? -highBad : lowGood;
    const hi = invert ? -lowGood : highBad;
    if (v <= lo) return "text-terminal-green";
    if (v >= hi) return "text-terminal-red";
    return "text-terminal-text";
  }

  if (err) return <div className="p-3 text-xs text-terminal-red">{err}</div>;
  if (!data) return <div className="p-3 text-xs text-terminal-dim">loading…</div>;

  const Cell = ({
    label,
    value,
    color,
    fmt = "num",
  }: {
    label: string;
    value: number | null;
    color?: string;
    fmt?: "num" | "pct" | "compact";
  }) => (
    <div className="flex justify-between border-b border-terminal-border py-1 text-xs">
      <span className="text-terminal-dim">{label}</span>
      <span className={`num ${color || ""}`}>
        {fmt === "pct"
          ? value !== null
            ? `${(value * 100).toFixed(2)}%`
            : "—"
          : fmt === "compact"
          ? fmtCompact(value)
          : fmtNum(value)}
      </span>
    </div>
  );

  return (
    <div className="grid grid-cols-3 gap-x-4 p-2">
      <div>
        <SectionHeader>Valuation</SectionHeader>
        <Cell label="P/E (TTM)" value={data.pe} color={pillColor(data.pe, 15, 30)} />
        <Cell label="Forward P/E" value={data.forward_pe} color={pillColor(data.forward_pe, 15, 30)} />
        <Cell label="P/B" value={data.pb} color={pillColor(data.pb, 1.5, 4)} />
        <Cell label="P/S" value={data.ps} color={pillColor(data.ps, 2, 8)} />
        <Cell label="EV/EBITDA" value={data.ev_ebitda} color={pillColor(data.ev_ebitda, 10, 20)} />
        <Cell label="PEG" value={data.peg} color={pillColor(data.peg, 1, 2)} />
      </div>
      <div>
        <SectionHeader>Profitability</SectionHeader>
        <Cell label="ROE" value={data.roe} fmt="pct" color={pillColor(data.roe, 0.20, 0.05, true)} />
        <Cell label="ROA" value={data.roa} fmt="pct" color={pillColor(data.roa, 0.10, 0.02, true)} />
        <Cell label="Gross Margin" value={data.gross_margin} fmt="pct" />
        <Cell label="Op Margin" value={data.operating_margin} fmt="pct" />
        <Cell label="Profit Margin" value={data.profit_margin} fmt="pct" />
        <Cell label="EPS (TTM)" value={data.eps_ttm} />
      </div>
      <div>
        <SectionHeader>Health & Yield</SectionHeader>
        <Cell label="Debt/Equity" value={data.debt_equity} color={pillColor(data.debt_equity, 50, 200)} />
        <Cell label="Current Ratio" value={data.current_ratio} color={pillColor(data.current_ratio, 1.5, 1, true)} />
        <Cell label="Quick Ratio" value={data.quick_ratio} />
        <Cell label="Div Yield" value={data.dividend_yield} fmt="pct" />
        <Cell label="Payout Ratio" value={data.payout_ratio} fmt="pct" />
        <Cell label="Mkt Cap" value={data.market_cap} fmt="compact" />
      </div>
      <div className="col-span-3 mt-2 text-[11px] text-terminal-dim">
        Sector: {data.sector || "—"} • Industry: {data.industry || "—"} • Currency: {data.currency || "—"}
      </div>
    </div>
  );
}

function SectionHeader({ children }: { children: React.ReactNode }) {
  return <div className="text-[10px] uppercase tracking-wider text-terminal-amber pb-1">{children}</div>;
}

function StatementsTab({ symbol }: { symbol: string }) {
  const [data, setData] = useState<Statements | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [active, setActive] = useState<"income_statement" | "balance_sheet" | "cash_flow">("income_statement");

  useEffect(() => {
    setErr(null);
    api.fundamentals.statements(symbol).then(setData).catch((e) => setErr(e.message));
  }, [symbol]);

  const table = data ? data[active] : {};
  const periods = Object.keys(table).sort().reverse();
  const rowKeys = useMemo(() => {
    const set = new Set<string>();
    Object.values(table).forEach((p) => Object.keys(p).forEach((k) => set.add(k)));
    return Array.from(set);
  }, [table]);

  if (err) return <div className="p-3 text-xs text-terminal-red">{err}</div>;
  if (!data) return <div className="p-3 text-xs text-terminal-dim">loading…</div>;

  return (
    <div className="p-2">
      <div className="flex gap-2 mb-2">
        <button
          onClick={() => setActive("income_statement")}
          className={`btn ${active === "income_statement" ? "border-terminal-amber text-terminal-amber" : ""}`}
        >Income</button>
        <button
          onClick={() => setActive("balance_sheet")}
          className={`btn ${active === "balance_sheet" ? "border-terminal-amber text-terminal-amber" : ""}`}
        >Balance</button>
        <button
          onClick={() => setActive("cash_flow")}
          className={`btn ${active === "cash_flow" ? "border-terminal-amber text-terminal-amber" : ""}`}
        >Cash Flow</button>
      </div>
      {periods.length === 0 ? (
        <div className="text-xs text-terminal-dim">No data available.</div>
      ) : (
        <div className="overflow-x-auto">
          <table className="text-xs w-full border-collapse">
            <thead>
              <tr className="text-terminal-dim border-b border-terminal-border">
                <th className="text-left py-1 px-2">Item</th>
                {periods.map((p) => (
                  <th key={p} className="text-right py-1 px-2 num">{p.slice(0, 7)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rowKeys.map((row) => (
                <tr key={row} className="border-b border-terminal-border hover:bg-terminal-panelAlt">
                  <td className="py-1 px-2 text-terminal-dim">{row}</td>
                  {periods.map((p) => (
                    <td key={p} className="py-1 px-2 text-right num">
                      {fmtCompact(table[p]?.[row] ?? null)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function QualityTab({ symbol }: { symbol: string }) {
  const [data, setData] = useState<Quality | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    setErr(null);
    api.fundamentals.quality(symbol).then(setData).catch((e) => setErr(e.message));
  }, [symbol]);

  if (err) return <div className="p-3 text-xs text-terminal-red">{err}</div>;
  if (!data) return <div className="p-3 text-xs text-terminal-dim">loading…</div>;

  const flagColor = (lvl: string) =>
    lvl === "good" ? "text-terminal-green" : lvl === "bad" ? "text-terminal-red" : "text-terminal-amber";

  return (
    <div className="p-2 grid grid-cols-2 gap-3 text-xs">
      <div>
        <SectionHeader>Quality Flags</SectionHeader>
        {data.flags.length === 0 && (
          <div className="text-terminal-dim">No quality data available.</div>
        )}
        {data.flags.map((f, i) => (
          <div key={i} className="border-b border-terminal-border py-1.5">
            <div className={`font-bold ${flagColor(f.level)}`}>
              {f.level === "good" ? "✓" : f.level === "bad" ? "✗" : "!"} {f.label}
            </div>
            <div className="text-terminal-dim text-[11px]">{f.detail}</div>
          </div>
        ))}
      </div>
      <div>
        <SectionHeader>Trends</SectionHeader>
        <Mini
          label="EPS CAGR (5y)"
          value={data.eps_growth_5y_pct !== null ? `${data.eps_growth_5y_pct.toFixed(2)}%` : "—"}
          color={colorClass(data.eps_growth_5y_pct)}
        />
        <Mini
          label="Revenue CAGR (5y)"
          value={data.rev_growth_5y_pct !== null ? `${data.rev_growth_5y_pct.toFixed(2)}%` : "—"}
          color={colorClass(data.rev_growth_5y_pct)}
        />
        <Mini
          label="FCF Positive Years"
          value={`${data.fcf_positive_years} / ${data.fcf_total_years}`}
        />
        <Mini
          label="Consecutive Div Years"
          value={String(data.consecutive_dividend_years)}
        />
        <SectionHeader>EPS History</SectionHeader>
        <Sparkline values={data.eps_history} />
        <SectionHeader>Revenue History</SectionHeader>
        <Sparkline values={data.revenue_history} />
        <SectionHeader>FCF History</SectionHeader>
        <Sparkline values={data.fcf_history} />
      </div>
    </div>
  );
}

function Mini({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <div className="flex justify-between border-b border-terminal-border py-1">
      <span className="text-terminal-dim">{label}</span>
      <span className={`num ${color || ""}`}>{value}</span>
    </div>
  );
}

function Sparkline({ values }: { values: number[] }) {
  if (!values.length) return <div className="text-terminal-dim text-[11px]">No data</div>;
  const max = Math.max(...values, 0);
  const min = Math.min(...values, 0);
  const range = max - min || 1;
  const w = 200;
  const h = 28;
  const step = w / Math.max(1, values.length - 1);
  const pts = values
    .map((v, i) => `${i * step},${h - ((v - min) / range) * h}`)
    .join(" ");
  return (
    <svg width={w} height={h} className="my-1">
      <polyline points={pts} fill="none" stroke="#ffb000" strokeWidth="1.5" />
    </svg>
  );
}

function ValuationTab({ symbol }: { symbol: string }) {
  const [growth, setGrowth] = useState(0.08);
  const [discount, setDiscount] = useState(0.10);
  const [terminal, setTerminal] = useState(0.03);
  const [data, setData] = useState<Valuation | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    setErr(null);
    api.fundamentals
      .valuation(symbol, growth, discount, terminal)
      .then(setData)
      .catch((e) => setErr(e.message));
  }, [symbol, growth, discount, terminal]);

  const upsideDcf =
    data && data.dcf && data.current_price ? (data.dcf - data.current_price) / data.current_price : null;
  const upsideGraham =
    data && data.graham_number && data.current_price
      ? (data.graham_number - data.current_price) / data.current_price
      : null;

  return (
    <div className="p-2 text-xs grid grid-cols-2 gap-4">
      <div>
        <SectionHeader>DCF Assumptions</SectionHeader>
        <Slider label="Growth Rate" value={growth} min={-0.1} max={0.4} step={0.01} onChange={setGrowth} />
        <Slider label="Discount Rate" value={discount} min={0.04} max={0.20} step={0.005} onChange={setDiscount} />
        <Slider label="Terminal Growth" value={terminal} min={0} max={0.06} step={0.005} onChange={setTerminal} />
      </div>
      <div>
        <SectionHeader>Results</SectionHeader>
        {err && <div className="text-terminal-red">{err}</div>}
        {data && (
          <>
            <Mini label="Current Price" value={fmtNum(data.current_price)} />
            <Mini label="EPS (TTM)" value={fmtNum(data.eps_ttm)} />
            <Mini label="Book Value" value={fmtNum(data.book_value)} />
            <Mini label="FCF/share" value={fmtNum(data.fcf_per_share)} />
            <div className="mt-2">
              <Mini
                label="DCF Fair Value"
                value={fmtNum(data.dcf)}
                color={upsideDcf !== null ? colorClass(upsideDcf) : ""}
              />
              <Mini
                label="DCF Upside"
                value={upsideDcf !== null ? fmtPct(upsideDcf * 100) : "—"}
                color={upsideDcf !== null ? colorClass(upsideDcf) : ""}
              />
              <Mini
                label="Graham Number"
                value={fmtNum(data.graham_number)}
                color={upsideGraham !== null ? colorClass(upsideGraham) : ""}
              />
              <Mini
                label="Graham Upside"
                value={upsideGraham !== null ? fmtPct(upsideGraham * 100) : "—"}
                color={upsideGraham !== null ? colorClass(upsideGraham) : ""}
              />
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function Slider({
  label,
  value,
  min,
  max,
  step,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
}) {
  return (
    <div className="py-1 border-b border-terminal-border">
      <div className="flex justify-between text-xs mb-1">
        <span className="text-terminal-dim">{label}</span>
        <span className="num text-terminal-amber">{(value * 100).toFixed(2)}%</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className="w-full accent-amber-500"
      />
    </div>
  );
}

// ---- Peers tab ----
function PeersTab({ symbol }: { symbol: string }) {
  const [data, setData] = useState<PeersResponse | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    setErr(null);
    apiExt
      .peers(symbol, 10)
      .then(setData)
      .catch((e) => setErr((e as Error).message))
      .finally(() => setLoading(false));
  }, [symbol]);

  if (loading) return <div className="p-3 text-xs text-terminal-dim">loading peers…</div>;
  if (err) return <div className="p-3 text-xs text-terminal-red">{err}</div>;
  if (!data) return null;
  if (data.peers.length === 0) {
    return (
      <div className="p-3 text-xs text-terminal-dim">
        {data.note || "No peers found. Run the Screener's 'Load Universe' to populate sector data."}
      </div>
    );
  }

  type Col = { key: keyof PeerRow; label: string; fmt: "num" | "pct" | "compact" };
  const cols: Col[] = [
    { key: "market_cap", label: "Mkt Cap", fmt: "compact" },
    { key: "pe", label: "P/E", fmt: "num" },
    { key: "pb", label: "P/B", fmt: "num" },
    { key: "ps", label: "P/S", fmt: "num" },
    { key: "ev_ebitda", label: "EV/EBITDA", fmt: "num" },
    { key: "roe", label: "ROE", fmt: "pct" },
    { key: "debt_equity", label: "D/E", fmt: "num" },
    { key: "current_ratio", label: "Curr", fmt: "num" },
    { key: "fcf_yield", label: "FCF Yld", fmt: "pct" },
    { key: "dividend_yield", label: "Div Yld", fmt: "pct" },
  ];

  function disp(v: number | null | undefined | string, fmt: "num" | "pct" | "compact") {
    if (typeof v === "string" || v === null || v === undefined) {
      return v ?? "—";
    }
    if (fmt === "compact") return fmtCompact(v);
    if (fmt === "pct") return `${(v * 100).toFixed(2)}%`;
    return fmtNum(v);
  }

  function diff(v: number | null, m: number | null): string {
    if (v === null || v === undefined || m === null || m === undefined || m === 0) return "";
    const d = ((v - m) / Math.abs(m)) * 100;
    return ` (${d >= 0 ? "+" : ""}${d.toFixed(0)}%)`;
  }

  return (
    <div className="p-2 text-xs">
      <div className="text-terminal-dim mb-2">
        Sector: <span className="text-terminal-amber">{data.sector || "—"}</span>
        {data.industry && <> • {data.industry}</>}
        {" — Top "}{data.peers.length}{" by market cap. Median row shown for context."}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-xs border-collapse">
          <thead>
            <tr className="text-terminal-dim border-b border-terminal-border">
              <th className="text-left py-1 px-2">Symbol</th>
              {cols.map((c) => (
                <th key={String(c.key)} className="text-right py-1 px-2">{c.label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.peers.map((p) => {
              const isFocal = p.symbol === data.symbol;
              return (
                <tr
                  key={p.symbol}
                  className={`border-b border-terminal-border ${
                    isFocal ? "bg-terminal-panelAlt" : "hover:bg-terminal-panelAlt"
                  }`}
                >
                  <td className={`py-1 px-2 font-bold ${isFocal ? "text-terminal-amber" : ""}`}>
                    {p.symbol}{isFocal ? " ★" : ""}
                  </td>
                  {cols.map((c) => {
                    const v = p[c.key] as number | null;
                    const m = data.medians[c.key as string] as number | null;
                    const text = disp(v, c.fmt);
                    return (
                      <td key={String(c.key)} className="py-1 px-2 text-right num">
                        {text}
                        <span className="text-terminal-dim text-[10px]">{diff(v, m)}</span>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
            {/* Median row */}
            <tr className="border-t-2 border-terminal-amber">
              <td className="py-1 px-2 text-terminal-amber italic">median</td>
              {cols.map((c) => {
                const m = data.medians[c.key as string] as number | null;
                return (
                  <td key={String(c.key)} className="py-1 px-2 text-right num text-terminal-amber">
                    {disp(m, c.fmt)}
                  </td>
                );
              })}
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ---- Historical P/E tab ----
function HistoricalPETab({ symbol }: { symbol: string }) {
  const [data, setData] = useState<HistoricalPEResponse | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    setErr(null);
    apiExt
      .historicalPE(symbol, 8)
      .then(setData)
      .catch((e) => setErr((e as Error).message))
      .finally(() => setLoading(false));
  }, [symbol]);

  if (loading) return <div className="p-3 text-xs text-terminal-dim">loading historical P/E…</div>;
  if (err) return <div className="p-3 text-xs text-terminal-red">{err}</div>;
  if (!data || data.series.length === 0) {
    return (
      <div className="p-3 text-xs text-terminal-dim">
        Not enough historical EPS data to compute trailing P/E.
      </div>
    );
  }

  const cheapVsMedian =
    data.current_pe !== null && data.median_pe !== null
      ? ((data.current_pe - data.median_pe) / data.median_pe) * 100
      : null;

  return (
    <div className="p-2 text-xs">
      <div className="grid grid-cols-4 gap-2 mb-2">
        <div className="panel p-2">
          <div className="text-terminal-dim text-[10px]">Current P/E</div>
          <div className="text-terminal-amber num text-lg">{fmtNum(data.current_pe)}</div>
        </div>
        <div className="panel p-2">
          <div className="text-terminal-dim text-[10px]">{data.years}y Median</div>
          <div className="num text-lg">{fmtNum(data.median_pe)}</div>
        </div>
        <div className="panel p-2">
          <div className="text-terminal-dim text-[10px]">{data.years}y Range</div>
          <div className="num">
            {fmtNum(data.min_pe)} — {fmtNum(data.max_pe)}
          </div>
        </div>
        <div className="panel p-2">
          <div className="text-terminal-dim text-[10px]">vs Median</div>
          <div className={`num text-lg ${colorClass(cheapVsMedian !== null ? -cheapVsMedian : null)}`}>
            {cheapVsMedian !== null ? `${cheapVsMedian >= 0 ? "+" : ""}${cheapVsMedian.toFixed(1)}%` : "—"}
          </div>
        </div>
      </div>
      <div style={{ width: "100%", height: 240 }}>
        <ResponsiveContainer>
          <LineChart data={data.series}>
            <CartesianGrid stroke="#1a1a1a" />
            <XAxis dataKey="date" stroke="#888" tick={{ fontSize: 10 }} minTickGap={30} />
            <YAxis stroke="#888" tick={{ fontSize: 10 }} domain={["auto", "auto"]} />
            <Tooltip
              contentStyle={{ background: "#0a0a0a", border: "1px solid #222", fontSize: 11 }}
              labelStyle={{ color: "#ffb000" }}
              formatter={(v: number) => fmtNum(v, 2)}
            />
            <Line type="monotone" dataKey="pe" stroke="#ffb000" dot={false} strokeWidth={1.5} />
            {data.median_pe !== null && (
              <ReferenceLine y={data.median_pe} stroke="#33b1ff" strokeDasharray="4 4" />
            )}
          </LineChart>
        </ResponsiveContainer>
      </div>
      <div className="text-[10px] text-terminal-dim mt-1">
        Blue dashed line = {data.years}y median P/E. Negative "vs Median" means current valuation is below historical norm (potentially cheap).
      </div>
    </div>
  );
}

// ---- Notes / research journal tab ----
function NotesTab({ symbol }: { symbol: string }) {
  const [notes, setNotes] = useState<NoteRow[]>([]);
  const [body, setBody] = useState("");
  const [tags, setTags] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);

  async function load() {
    setErr(null);
    try {
      const r = await apiExt.notes.list(symbol);
      setNotes(r.notes);
    } catch (e) {
      setErr((e as Error).message);
    }
  }
  useEffect(() => {
    load();
    setEditingId(null);
    setBody("");
    setTags("");
  }, [symbol]);

  async function save() {
    if (!body.trim()) return;
    try {
      if (editingId !== null) {
        await apiExt.notes.update(editingId, body, tags);
      } else {
        await apiExt.notes.add(symbol, body, tags);
      }
      setBody("");
      setTags("");
      setEditingId(null);
      load();
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  function editNote(n: NoteRow) {
    setEditingId(n.id);
    setBody(n.body);
    setTags(n.tags);
  }

  async function deleteNote(id: number) {
    if (!confirm("Delete this note?")) return;
    await apiExt.notes.remove(id);
    load();
  }

  return (
    <div className="p-2 text-xs grid grid-cols-12 gap-2">
      <div className="col-span-7 panel p-2 flex flex-col">
        <div className="text-terminal-amber text-[10px] uppercase tracking-wider mb-1">
          {editingId !== null ? `Editing note #${editingId}` : `New note for ${symbol}`}
        </div>
        <textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder="Investment thesis, why bought, what to watch for, exit criteria..."
          className="input min-h-[140px] resize-y"
        />
        <input
          value={tags}
          onChange={(e) => setTags(e.target.value)}
          placeholder="Tags (comma-separated): thesis, risks, valuation, q4-2024"
          className="input mt-2"
        />
        <div className="flex gap-2 mt-2">
          <button onClick={save} className="btn-amber">
            {editingId !== null ? "Update" : "Save"}
          </button>
          {editingId !== null && (
            <button
              onClick={() => { setEditingId(null); setBody(""); setTags(""); }}
              className="btn"
            >Cancel</button>
          )}
          <span className="text-terminal-dim self-center">{body.length} chars</span>
        </div>
        {err && <div className="text-terminal-red mt-2">{err}</div>}
      </div>
      <div className="col-span-5 overflow-y-auto" style={{ maxHeight: 380 }}>
        <div className="text-terminal-amber text-[10px] uppercase tracking-wider mb-1">
          Journal ({notes.length})
        </div>
        {notes.length === 0 && (
          <div className="text-terminal-dim">No notes yet. Capture your thesis on the left.</div>
        )}
        {notes.map((n) => (
          <div key={n.id} className="border-b border-terminal-border py-2">
            <div className="flex justify-between items-start">
              <div className="text-[10px] text-terminal-dim">{n.created_at}</div>
              <div className="flex gap-2">
                <button onClick={() => editNote(n)} className="text-terminal-blue text-[10px]">edit</button>
                <button onClick={() => deleteNote(n.id)} className="text-terminal-red text-[10px]">×</button>
              </div>
            </div>
            <div className="whitespace-pre-wrap mt-1 text-terminal-text">{n.body}</div>
            {n.tags && (
              <div className="mt-1 text-[10px]">
                {n.tags.split(",").map((t, i) => (
                  <span key={i} className="inline-block bg-terminal-border text-terminal-amber px-1 mr-1 rounded-sm">
                    {t.trim()}
                  </span>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

// ---- Supply chain dependency map ----
function SupplyTab({ symbol, onSelect }: { symbol: string; onSelect?: (s: string) => void }) {
  const [data, setData] = useState<SupplyChainResponse | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [showAdd, setShowAdd] = useState(false);
  const [direction, setDirection] = useState<"buy" | "sell">("buy");
  const [counterparty, setCounterparty] = useState("");
  const [product, setProduct] = useState("");
  const [sourceUrl, setSourceUrl] = useState("");
  const [saveErr, setSaveErr] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    setErr(null);
    try {
      const r = await apiExt.supplyChain.get(symbol);
      setData(r);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
    // Reset add-form state on symbol change.
    setShowAdd(false);
    setCounterparty("");
    setProduct("");
    setSourceUrl("");
    setSaveErr(null);
  }, [symbol]);

  async function save() {
    setSaveErr(null);
    if (!counterparty.trim() || !product.trim()) {
      setSaveErr("Counterparty ticker and product description are required");
      return;
    }
    // direction = "buy" means: focal symbol BUYS from counterparty.
    // direction = "sell" means: counterparty BUYS from focal symbol.
    const customer = direction === "buy" ? symbol : counterparty;
    const supplier = direction === "buy" ? counterparty : symbol;
    try {
      await apiExt.supplyChain.add(customer, supplier, product, sourceUrl);
      setCounterparty("");
      setProduct("");
      setSourceUrl("");
      setShowAdd(false);
      load();
    } catch (e) {
      setSaveErr((e as Error).message);
    }
  }

  async function remove(id: number) {
    if (!confirm("Remove this supply-chain link?")) return;
    try {
      await apiExt.supplyChain.remove(id);
      load();
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  if (loading) return <div className="p-3 text-xs text-terminal-dim">loading dependencies…</div>;
  if (err) return <div className="p-3 text-xs text-terminal-red">{err}</div>;
  if (!data) return null;

  return (
    <div className="p-2 text-xs flex flex-col h-full">
      <div className="flex justify-between items-center mb-2">
        <div className="text-terminal-dim text-[11px]">
          Curated registry of public-company supply relationships. Edit freely — these are
          not authoritative.
        </div>
        <div className="flex items-center gap-2">
          <a
            href="#dependencies"
            onClick={(e) => {
              e.preventDefault();
              // Dispatch a custom event the Terminal layout listens for. Avoids
              // having to plumb a navigate callback through every Fundamentals
              // tab just for this one link.
              window.dispatchEvent(
                new CustomEvent("terminal:navigate", { detail: { view: "dependencies" } })
              );
            }}
            className="text-terminal-blue text-[11px] hover:underline"
            title="Open the same data as an interactive graph"
          >
            view as graph →
          </a>
          <button onClick={() => setShowAdd((v) => !v)} className="btn-amber text-[11px]">
            {showAdd ? "cancel" : "+ add link"}
          </button>
        </div>
      </div>

      {showAdd && (
        <div className="panel p-2 mb-2 grid grid-cols-12 gap-2">
          <div className="col-span-3 flex flex-col">
            <label className="text-terminal-dim text-[10px] uppercase tracking-wider mb-1">
              Direction
            </label>
            <select
              value={direction}
              onChange={(e) => setDirection(e.target.value as "buy" | "sell")}
              className="input"
            >
              <option value="buy">{symbol} buys from →</option>
              <option value="sell">{symbol} sells to →</option>
            </select>
          </div>
          <div className="col-span-2 flex flex-col">
            <label className="text-terminal-dim text-[10px] uppercase tracking-wider mb-1">
              Counterparty
            </label>
            <input
              value={counterparty}
              onChange={(e) => setCounterparty(e.target.value.toUpperCase())}
              placeholder="e.g. TSM"
              className="input"
              maxLength={20}
            />
          </div>
          <div className="col-span-4 flex flex-col">
            <label className="text-terminal-dim text-[10px] uppercase tracking-wider mb-1">
              Product / relationship
            </label>
            <input
              value={product}
              onChange={(e) => setProduct(e.target.value)}
              placeholder="e.g. EUV lithography systems"
              className="input"
              maxLength={200}
            />
          </div>
          <div className="col-span-3 flex flex-col">
            <label className="text-terminal-dim text-[10px] uppercase tracking-wider mb-1">
              Source URL (optional)
            </label>
            <input
              value={sourceUrl}
              onChange={(e) => setSourceUrl(e.target.value)}
              placeholder="https://…"
              className="input"
              maxLength={500}
            />
          </div>
          <div className="col-span-12 flex items-center gap-2">
            <button onClick={save} className="btn-amber">Save</button>
            {saveErr && <span className="text-terminal-red text-[11px]">{saveErr}</span>}
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 gap-2 flex-1 min-h-0">
        <SupplyColumn
          title={`${symbol} BUYS FROM`}
          subtitle={`${data.supplier_count} supplier${data.supplier_count === 1 ? "" : "s"}`}
          rows={data.suppliers}
          counterpartyKey="supplier"
          empty="No suppliers recorded yet."
          onSelect={onSelect}
          onRemove={remove}
        />
        <SupplyColumn
          title={`${symbol} SELLS TO`}
          subtitle={`${data.customer_count} customer${data.customer_count === 1 ? "" : "s"}`}
          rows={data.customers}
          counterpartyKey="customer"
          empty="No customers recorded yet."
          onSelect={onSelect}
          onRemove={remove}
        />
      </div>
    </div>
  );
}

function SupplyColumn({
  title,
  subtitle,
  rows,
  counterpartyKey,
  empty,
  onSelect,
  onRemove,
}: {
  title: string;
  subtitle: string;
  rows: SupplyLink[];
  counterpartyKey: "supplier" | "customer";
  empty: string;
  onSelect?: (s: string) => void;
  onRemove: (id: number) => void;
}) {
  return (
    <div className="panel p-2 flex flex-col min-h-0">
      <div className="flex justify-between items-baseline mb-1">
        <span className="text-terminal-amber text-[10px] uppercase tracking-wider">
          {title}
        </span>
        <span className="text-terminal-dim text-[10px]">{subtitle}</span>
      </div>
      <div className="overflow-y-auto flex-1">
        {rows.length === 0 ? (
          <div className="text-terminal-dim text-[11px] mt-2">{empty}</div>
        ) : (
          rows.map((r) => {
            const ticker = r[counterpartyKey];
            return (
              <div
                key={r.id}
                className="border-b border-terminal-border py-1.5 flex items-start gap-2"
              >
                <button
                  onClick={() => onSelect?.(ticker)}
                  disabled={!onSelect}
                  title={onSelect ? `Switch to ${ticker}` : ticker}
                  className={`text-terminal-amber font-bold text-xs num min-w-[80px] text-left ${
                    onSelect ? "hover:underline cursor-pointer" : "cursor-default"
                  }`}
                >
                  {ticker}
                </button>
                <div className="flex-1">
                  <div className="text-terminal-text">{r.product}</div>
                  {r.source_url && (
                    <a
                      href={r.source_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-terminal-blue text-[10px] hover:underline"
                    >
                      source ↗
                    </a>
                  )}
                </div>
                <button
                  onClick={() => onRemove(r.id)}
                  className="text-terminal-red text-[10px]"
                  title="Remove this link"
                >
                  ×
                </button>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
