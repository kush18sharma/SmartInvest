import { useRef, useState } from "react";
import {
  useAddTransaction,
  useAllocation,
  useDeleteTransaction,
  useImportTransactionsCsv,
  usePerformance,
  usePortfolioSummary,
  usePositions,
  useRealizedGains,
  useTransactions,
  useXirr,
} from "../lib/queries";
import { fmtCompact, fmtNum, fmtPct, colorClass, fmtMoney } from "../lib/format";
import {
  PieChart,
  Pie,
  Cell,
  ResponsiveContainer,
  Tooltip,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Legend,
} from "recharts";

const PIE_COLORS = ["#ffb000", "#33b1ff", "#00ff88", "#ff3b3b", "#a78bfa", "#f472b6", "#fbbf24", "#22d3ee"];
const LINE_COLORS: Record<string, string> = {
  "S&P 500": "#33b1ff",
  "NIFTY 50": "#a78bfa",
  USD: "#ffb000",
  INR: "#00ff88",
};

export function Portfolio() {
  const [tab, setTab] = useState<"overview" | "performance" | "transactions" | "allocation" | "tax">("overview");

  return (
    <div className="h-full p-1">
      <div className="panel h-full flex flex-col">
        <div className="panel-header">
          <span>Portfolio</span>
          <div className="flex flex-wrap gap-0 min-w-0">
            {(["overview", "performance", "transactions", "allocation", "tax"] as const).map((t) => (
              <div key={t} onClick={() => setTab(t)} className={`tab ${tab === t ? "tab-active" : ""}`}>{t}</div>
            ))}
          </div>
        </div>
        <div className="flex-1 overflow-auto">
          {tab === "overview" && <Overview />}
          {tab === "performance" && <Performance />}
          {tab === "transactions" && <Transactions />}
          {tab === "allocation" && <AllocationTab />}
          {tab === "tax" && <TaxTab />}
        </div>
      </div>
    </div>
  );
}

function Overview() {
  const positionsQuery = usePositions();
  const summaryQuery = usePortfolioSummary();
  const xirrQuery = useXirr();

  const positions = positionsQuery.data?.positions ?? [];
  const summary = summaryQuery.data ?? null;
  const xirr = xirrQuery.data?.xirr ?? {};

  const err =
    [positionsQuery.error, summaryQuery.error, xirrQuery.error].find(Boolean) ?? null;

  return (
    <div className="p-2 text-xs">
      {err && <div className="text-terminal-red mb-2">{(err as Error).message}</div>}

      {summary && (
        <div className="grid grid-cols-4 gap-2 mb-3">
          {Object.entries(summary.by_currency).map(([ccy, t]) => (
            <div key={ccy} className="panel p-2">
              <div className="text-terminal-dim text-[10px]">Market Value ({ccy})</div>
              <div className="text-terminal-amber text-lg num">{fmtMoney(t.market_value, ccy)}</div>
              <div className={`num ${colorClass(t.unrealized)}`}>
                Unrealized {fmtMoney(t.unrealized, ccy)}
              </div>
              <div className={`num ${colorClass(t.realized)}`}>
                Realized {fmtMoney(t.realized, ccy)}
              </div>
              <div className="text-terminal-dim">
                XIRR{" "}
                <span className={`num ${colorClass(xirr[ccy]?.xirr_pct)}`}>
                  {xirr[ccy]?.xirr_pct !== null && xirr[ccy]?.xirr_pct !== undefined
                    ? `${(xirr[ccy].xirr_pct as number).toFixed(2)}%`
                    : "—"}
                </span>
              </div>
            </div>
          ))}
          {Object.keys(summary.by_currency).length === 0 && (
            <div className="col-span-4 text-terminal-dim">
              No transactions yet. Add buys/sells under the Transactions tab to populate your portfolio.
            </div>
          )}
        </div>
      )}

      <table className="w-full text-xs border-collapse">
        <thead>
          <tr className="text-terminal-dim border-b border-terminal-border">
            <th className="text-left py-1 px-2">Symbol</th>
            <th className="text-right py-1 px-2">Qty</th>
            <th className="text-right py-1 px-2">Avg Cost</th>
            <th className="text-right py-1 px-2">Last</th>
            <th className="text-right py-1 px-2">Mkt Value</th>
            <th className="text-right py-1 px-2">Unrealized</th>
            <th className="text-right py-1 px-2">%</th>
            <th className="text-left py-1 px-2">Sector</th>
            <th className="text-left py-1 px-2">Ccy</th>
          </tr>
        </thead>
        <tbody>
          {positions.map((p) => (
            <tr key={p.symbol} className="border-b border-terminal-border hover:bg-terminal-panelAlt">
              <td className="py-1 px-2 font-bold text-terminal-amber">{p.symbol}</td>
              <td className="py-1 px-2 text-right num">{fmtNum(p.quantity, 2)}</td>
              <td className="py-1 px-2 text-right num">{fmtNum(p.avg_cost)}</td>
              <td className="py-1 px-2 text-right num">{fmtNum(p.last_price)}</td>
              <td className="py-1 px-2 text-right num">{fmtCompact(p.market_value)}</td>
              <td className={`py-1 px-2 text-right num ${colorClass(p.unrealized_gain)}`}>
                {fmtCompact(p.unrealized_gain)}
              </td>
              <td className={`py-1 px-2 text-right num ${colorClass(p.unrealized_gain_pct)}`}>
                {fmtPct(p.unrealized_gain_pct)}
              </td>
              <td className="py-1 px-2 text-terminal-dim">{p.sector || "—"}</td>
              <td className="py-1 px-2 text-terminal-dim">{p.currency}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Performance() {
  // Cached for 6h, so revisiting the tab no longer re-runs the 10-30s rebuild.
  const { data, error, isLoading: loading } = usePerformance();
  const err = error ? (error as Error).message : null;

  if (loading) return <div className="p-3 text-xs text-terminal-dim">Loading performance (may take 10-30s on first load)…</div>;
  if (err) return <div className="p-3 text-xs text-terminal-red">{err}</div>;
  if (!data) return null;

  const seriesKeys = Object.keys(data.series);
  const benchKeys = Object.keys(data.benchmarks);
  if (seriesKeys.length === 0 && benchKeys.length === 0) {
    return (
      <div className="p-3 text-xs text-terminal-dim">
        No performance data yet — add transactions in the Transactions tab.
      </div>
    );
  }

  // Merge into a single date-indexed dataset for the chart
  const merged: Record<string, Record<string, number | string>> = {};
  for (const ccy of seriesKeys) {
    for (const p of data.series[ccy]) {
      if (!merged[p.date]) merged[p.date] = { date: p.date };
      merged[p.date][`Portfolio (${ccy})`] = p.value;
    }
  }
  for (const b of benchKeys) {
    for (const p of data.benchmarks[b]) {
      if (!merged[p.date]) merged[p.date] = { date: p.date };
      merged[p.date][b] = p.value;
    }
  }
  const chartData = Object.values(merged).sort((a, b) =>
    String(a.date).localeCompare(String(b.date))
  );

  return (
    <div className="p-2 text-xs h-full min-h-0 flex flex-col">
      <div className="text-terminal-dim mb-2 shrink-0">
        Period: <span className="text-terminal-amber">{data.period}</span> • Indexed to 100 at start.
        Portfolio shown per-currency (we don't auto-FX-convert).
      </div>
      <div className="flex-1 min-h-[200px]">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={chartData}>
            <CartesianGrid strokeDasharray="3 3" stroke="#1a1a1a" />
            <XAxis dataKey="date" stroke="#888" tick={{ fontSize: 10 }} minTickGap={40} />
            <YAxis stroke="#888" tick={{ fontSize: 10 }} domain={["auto", "auto"]} />
            <Tooltip
              contentStyle={{ background: "#0a0a0a", border: "1px solid #222", fontSize: 11 }}
              labelStyle={{ color: "#ffb000" }}
            />
            <Legend wrapperStyle={{ fontSize: 11 }} />
            {seriesKeys.map((ccy) => (
              <Line
                key={ccy}
                type="monotone"
                dataKey={`Portfolio (${ccy})`}
                stroke={LINE_COLORS[ccy] || "#ffb000"}
                dot={false}
                strokeWidth={2}
              />
            ))}
            {benchKeys.map((b) => (
              <Line
                key={b}
                type="monotone"
                dataKey={b}
                stroke={LINE_COLORS[b] || "#888"}
                dot={false}
                strokeWidth={1.5}
                strokeDasharray="4 2"
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

function Transactions() {
  const [actionErr, setActionErr] = useState<string | null>(null);
  const [form, setForm] = useState({
    symbol: "",
    side: "BUY" as "BUY" | "SELL",
    quantity: "",
    price: "",
    fees: "0",
    trade_date: new Date().toISOString().slice(0, 10),
    notes: "",
  });
  const fileRef = useRef<HTMLInputElement>(null);

  const { data, error: listError } = useTransactions();
  const txs = data?.transactions ?? [];

  // Each of these invalidates the whole /portfolio key prefix, so Overview,
  // Allocation and Tax all pick the change up without their own reloads.
  const addTx = useAddTransaction();
  const deleteTx = useDeleteTransaction();
  const importCsv = useImportTransactionsCsv();

  const err = actionErr ?? (listError ? (listError as Error).message : null);

  async function add() {
    setActionErr(null);
    try {
      await addTx.mutateAsync({
        symbol: form.symbol.trim().toUpperCase(),
        side: form.side,
        quantity: parseFloat(form.quantity),
        price: parseFloat(form.price),
        fees: parseFloat(form.fees) || 0,
        currency: undefined as unknown as string,
        trade_date: form.trade_date,
        notes: form.notes,
      });
      setForm({ ...form, symbol: "", quantity: "", price: "", notes: "" });
    } catch (e) {
      setActionErr((e as Error).message);
    }
  }

  async function importFile(file: File) {
    setActionErr(null);
    try {
      const r = await importCsv.mutateAsync(file);
      alert(`Imported ${r.inserted} transactions. ${r.errors.length} errors.`);
    } catch (e) {
      setActionErr((e as Error).message);
    }
  }

  return (
    <div className="p-2 text-xs">
      {err && <div className="text-terminal-red mb-2">{err}</div>}

      <div className="panel p-2 mb-3">
        <div className="text-terminal-amber text-[10px] uppercase tracking-wider mb-2">
          Add Transaction
        </div>
        <div className="grid grid-cols-7 gap-2">
          <input
            className="input col-span-1"
            placeholder="Symbol"
            value={form.symbol}
            onChange={(e) => setForm({ ...form, symbol: e.target.value })}
          />
          <select
            className="input col-span-1"
            value={form.side}
            onChange={(e) => setForm({ ...form, side: e.target.value as "BUY" | "SELL" })}
          >
            <option value="BUY">BUY</option>
            <option value="SELL">SELL</option>
          </select>
          <input
            className="input col-span-1"
            type="number"
            step="any"
            placeholder="Quantity"
            value={form.quantity}
            onChange={(e) => setForm({ ...form, quantity: e.target.value })}
          />
          <input
            className="input col-span-1"
            type="number"
            step="any"
            placeholder="Price"
            value={form.price}
            onChange={(e) => setForm({ ...form, price: e.target.value })}
          />
          <input
            className="input col-span-1"
            type="number"
            step="any"
            placeholder="Fees"
            value={form.fees}
            onChange={(e) => setForm({ ...form, fees: e.target.value })}
          />
          <input
            className="input col-span-1"
            type="date"
            value={form.trade_date}
            onChange={(e) => setForm({ ...form, trade_date: e.target.value })}
          />
          <button onClick={add} className="btn-amber col-span-1">Add</button>
        </div>
        <div className="mt-2 flex items-center gap-2">
          <input
            ref={fileRef}
            type="file"
            accept=".csv"
            onChange={(e) => e.target.files?.[0] && importFile(e.target.files[0])}
            className="text-xs text-terminal-dim"
          />
          <span className="text-[11px] text-terminal-dim">
            CSV columns: symbol, side, quantity, price, trade_date, [fees], [currency], [notes]
          </span>
        </div>
      </div>

      <table className="w-full text-xs border-collapse">
        <thead>
          <tr className="text-terminal-dim border-b border-terminal-border">
            <th className="text-left py-1 px-2">Date</th>
            <th className="text-left py-1 px-2">Symbol</th>
            <th className="text-left py-1 px-2">Side</th>
            <th className="text-right py-1 px-2">Qty</th>
            <th className="text-right py-1 px-2">Price</th>
            <th className="text-right py-1 px-2">Fees</th>
            <th className="text-left py-1 px-2">Ccy</th>
            <th className="text-left py-1 px-2">Source</th>
            <th className="text-left py-1 px-2">Notes</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {txs.map((t) => (
            <tr key={t.id} className="border-b border-terminal-border hover:bg-terminal-panelAlt">
              <td className="py-1 px-2">{t.trade_date}</td>
              <td className="py-1 px-2 font-bold text-terminal-amber">{t.symbol}</td>
              <td className={`py-1 px-2 ${t.side === "BUY" ? "text-terminal-green" : "text-terminal-red"}`}>{t.side}</td>
              <td className="py-1 px-2 text-right num">{fmtNum(t.quantity)}</td>
              <td className="py-1 px-2 text-right num">{fmtNum(t.price)}</td>
              <td className="py-1 px-2 text-right num">{fmtNum(t.fees)}</td>
              <td className="py-1 px-2 text-terminal-dim">{t.currency}</td>
              <td className="py-1 px-2">
                {t.source === "PAPER" ? (
                  <span className="text-terminal-amber">PAPER</span>
                ) : (
                  <span className="text-terminal-dim">—</span>
                )}
              </td>
              <td className="py-1 px-2 text-terminal-dim truncate max-w-xs">{t.notes}</td>
              <td className="py-1 px-2 text-right">
                {/* Paper rows are owned by the broker: deleting one here would
                    leave its fill pointing at nothing. Reset the paper account
                    instead. */}
                <button
                  onClick={() => {
                    if (confirm(`Delete transaction ${t.id}?`)) deleteTx.mutate(t.id);
                  }}
                  disabled={t.source === "PAPER"}
                  title={
                    t.source === "PAPER"
                      ? "Mirrored from the paper broker — reset the paper account to remove it"
                      : "Delete"
                  }
                  className="text-terminal-red disabled:opacity-20"
                >×</button>
              </td>
            </tr>
          ))}
          {txs.length === 0 && (
            <tr><td colSpan={10} className="py-4 text-center text-terminal-dim">No transactions yet</td></tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

function AllocationTab() {
  const { data, error } = useAllocation();
  const err = error ? (error as Error).message : null;

  if (err) return <div className="p-2 text-xs text-terminal-red">{err}</div>;
  if (!data) return <div className="p-2 text-xs text-terminal-dim">loading…</div>;

  return (
    <div className="p-2 text-xs h-full min-h-0 overflow-y-auto">
      {data.concentration_warnings.length > 0 && (
        <div className="panel p-2 mb-3 border-terminal-amber">
          <div className="text-terminal-amber text-[10px] uppercase tracking-wider mb-1">
            Concentration warnings
          </div>
          {data.concentration_warnings.map((w, i) => (
            <div key={i} className="text-terminal-amber">! {w.message}</div>
          ))}
        </div>
      )}
      {/* auto-fit rather than a fixed 3 columns: the breakpoint has to follow
          the panel's own width, and Tailwind's responsive prefixes key off the
          viewport, which is the wrong axis for a panel given a fraction of it. */}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-3">
        <AllocChart title="By Sector" data={data.by_sector} />
        <AllocChart title="By Geography" data={data.by_geography} />
        <AllocChart title="By Asset Class" data={data.by_asset_class} />
      </div>
    </div>
  );
}

function AllocChart({ title, data }: { title: string; data: { key: string; value: number; pct: number }[] }) {
  return (
    <div className="panel p-2">
      <div className="text-terminal-amber text-[10px] uppercase tracking-wider mb-2">{title}</div>
      {/* Square-ish box scaled off the card width, with percentage radii, so
          the donut tracks the column instead of clipping when it narrows. */}
      <div className="w-full aspect-[5/4] min-h-[140px] max-h-[260px]">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={data}
              dataKey="value"
              nameKey="key"
              outerRadius="80%"
              innerRadius="40%"
              paddingAngle={1}
            >
              {data.map((_, i) => (
                <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} stroke="#000" />
              ))}
            </Pie>
            <Tooltip
              contentStyle={{ background: "#0a0a0a", border: "1px solid #222", fontSize: 11 }}
              formatter={(v: number) => fmtCompact(v)}
            />
          </PieChart>
        </ResponsiveContainer>
      </div>
      <div className="text-[11px]">
        {data.slice(0, 8).map((d, i) => (
          <div key={d.key} className="flex justify-between border-b border-terminal-border py-0.5">
            <span className="flex items-center gap-1">
              <span style={{ background: PIE_COLORS[i % PIE_COLORS.length] }} className="inline-block w-2 h-2"></span>
              {d.key}
            </span>
            <span className="num text-terminal-dim">{d.pct.toFixed(1)}%</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function TaxTab() {
  const { data, error } = useRealizedGains();
  const err = error ? (error as Error).message : null;

  if (err) return <div className="p-2 text-xs text-terminal-red">{err}</div>;
  if (!data) return <div className="p-2 text-xs text-terminal-dim">loading…</div>;

  return (
    <div className="p-2 text-xs">
      <div className="panel p-2 mb-3">
        <div className="text-terminal-amber text-[10px] uppercase tracking-wider mb-2">
          Realized Gains Summary (FIFO matched)
        </div>
        {Object.keys(data.summary).length === 0 && (
          <div className="text-terminal-dim">No realized lots (no SELL transactions yet).</div>
        )}
        <div className="grid grid-cols-4 gap-2">
          {Object.entries(data.summary).map(([k, v]) => (
            <div key={k} className="border border-terminal-border p-2">
              <div className="text-terminal-dim text-[10px]">{k}</div>
              <div className={`text-sm num ${colorClass(v.gain)}`}>{fmtCompact(v.gain)}</div>
              <div className="text-terminal-dim">{v.count} lot{v.count === 1 ? "" : "s"}</div>
            </div>
          ))}
        </div>
      </div>

      <table className="w-full text-xs border-collapse">
        <thead>
          <tr className="text-terminal-dim border-b border-terminal-border">
            <th className="text-left py-1 px-2">Symbol</th>
            <th className="text-left py-1 px-2">Buy</th>
            <th className="text-left py-1 px-2">Sell</th>
            <th className="text-right py-1 px-2">Qty</th>
            <th className="text-right py-1 px-2">Cost</th>
            <th className="text-right py-1 px-2">Proceeds</th>
            <th className="text-right py-1 px-2">Gain</th>
            <th className="text-right py-1 px-2">Held (d)</th>
            <th className="text-left py-1 px-2">Term</th>
            <th className="text-left py-1 px-2">Jurisdiction</th>
          </tr>
        </thead>
        <tbody>
          {data.lots.map((l, i) => (
            <tr key={i} className="border-b border-terminal-border hover:bg-terminal-panelAlt">
              <td className="py-1 px-2 font-bold text-terminal-amber">{l.symbol}</td>
              <td className="py-1 px-2">{l.buy_date}</td>
              <td className="py-1 px-2">{l.sell_date}</td>
              <td className="py-1 px-2 text-right num">{fmtNum(l.quantity)}</td>
              <td className="py-1 px-2 text-right num">{fmtNum(l.cost)}</td>
              <td className="py-1 px-2 text-right num">{fmtNum(l.proceeds)}</td>
              <td className={`py-1 px-2 text-right num ${colorClass(l.gain)}`}>{fmtNum(l.gain)}</td>
              <td className="py-1 px-2 text-right num">{l.holding_days}</td>
              <td className={`py-1 px-2 ${l.term === "LTCG" ? "text-terminal-green" : "text-terminal-amber"}`}>{l.term}</td>
              <td className="py-1 px-2 text-terminal-dim">{l.jurisdiction}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
