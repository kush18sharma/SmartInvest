import { useEffect, useState } from "react";
import { api, type Filter, type SavedScreen, type ScreenerRow } from "../lib/api";
import { fmtCompact, fmtNum } from "../lib/format";

const COLUMNS = [
  { key: "market_cap", label: "Market Cap", fmt: "compact" },
  { key: "pe", label: "P/E", fmt: "num" },
  { key: "pb", label: "P/B", fmt: "num" },
  { key: "ps", label: "P/S", fmt: "num" },
  { key: "ev_ebitda", label: "EV/EBITDA", fmt: "num" },
  { key: "roe", label: "ROE", fmt: "pct" },
  { key: "debt_equity", label: "D/E", fmt: "num" },
  { key: "current_ratio", label: "Curr Ratio", fmt: "num" },
  { key: "fcf_yield", label: "FCF Yield", fmt: "pct" },
  { key: "dividend_yield", label: "Div Yield", fmt: "pct" },
  { key: "payout_ratio", label: "Payout", fmt: "pct" },
  { key: "rev_growth_5y", label: "Rev Growth", fmt: "pct" },
  { key: "eps_growth_5y", label: "EPS Growth", fmt: "pct" },
] as const;

const OPS = [">", "<", ">=", "<=", "=", "!="] as const;

interface Props {
  onSelect: (sym: string) => void;
}

export function Screener({ onSelect }: Props) {
  const [filters, setFilters] = useState<Filter[]>([
    { column: "pe", op: "<", value: 20 },
    { column: "roe", op: ">", value: 0.15 },
  ]);
  const [results, setResults] = useState<ScreenerRow[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saved, setSaved] = useState<SavedScreen[]>([]);
  const [prebuilt, setPrebuilt] = useState<Record<string, { name: string; filters: Filter[] }>>({});
  const [universeStatus, setUniverseStatus] = useState<string>("");

  useEffect(() => {
    api.screener.saved().then((r) => setSaved(r.screens)).catch(() => {});
    api.screener.prebuilt().then((r) => setPrebuilt(r.screens)).catch(() => {});
  }, []);

  async function run() {
    setRunning(true);
    setErr(null);
    try {
      const r = await api.screener.run(filters, "ALL", 200);
      setResults(r.results);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setRunning(false);
    }
  }

  async function loadUniverse() {
    setLoading(true);
    setUniverseStatus("Loading universe (this can take a minute)...");
    try {
      const r = await api.screener.loadUniverse("ALL");
      setUniverseStatus(`Loaded ${r.loaded} symbols • ${r.errors.length} errors`);
    } catch (e) {
      setUniverseStatus((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  async function save() {
    const name = prompt("Screen name?");
    if (!name) return;
    await api.screener.save(name, filters, "ALL");
    api.screener.saved().then((r) => setSaved(r.screens));
  }

  function applyPrebuilt(key: string) {
    const p = prebuilt[key];
    if (p) setFilters(p.filters);
  }

  function applySaved(s: SavedScreen) {
    setFilters(s.filters);
  }

  function update(i: number, patch: Partial<Filter>) {
    setFilters(filters.map((f, j) => (j === i ? { ...f, ...patch } : f)));
  }
  function remove(i: number) {
    setFilters(filters.filter((_, j) => j !== i));
  }
  function add() {
    setFilters([...filters, { column: "market_cap", op: ">", value: 1e9 }]);
  }

  return (
    <div className="h-full p-1">
      <div className="panel h-full flex flex-col">
        <div className="panel-header">
          <span>Screener</span>
          <div className="flex gap-1">
            <button onClick={loadUniverse} disabled={loading} className="btn">
              {loading ? "Loading..." : "Load Universe"}
            </button>
            <button onClick={save} className="btn">Save</button>
            <button onClick={run} disabled={running} className="btn-amber">
              {running ? "Running..." : "Run"}
            </button>
          </div>
        </div>
        <div className="flex-1 grid grid-cols-12 gap-1 p-1 min-h-0">
          {/* Filters + saved */}
          <div className="col-span-3 flex flex-col gap-1 min-h-0">
            <div className="panel p-2 text-xs">
              <div className="text-terminal-amber text-[10px] uppercase tracking-wider mb-2">
                Filters
              </div>
              {filters.map((f, i) => (
                <div key={i} className="flex gap-1 mb-1">
                  <select
                    className="input flex-1"
                    value={f.column}
                    onChange={(e) => update(i, { column: e.target.value })}
                  >
                    {COLUMNS.map((c) => (
                      <option key={c.key} value={c.key}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                  <select
                    className="input"
                    value={f.op}
                    onChange={(e) => update(i, { op: e.target.value as Filter["op"] })}
                  >
                    {OPS.map((o) => (
                      <option key={o} value={o}>{o}</option>
                    ))}
                  </select>
                  <input
                    className="input w-20"
                    type="number"
                    step="any"
                    value={f.value}
                    onChange={(e) => update(i, { value: parseFloat(e.target.value) })}
                  />
                  <button onClick={() => remove(i)} className="text-terminal-red px-1">×</button>
                </div>
              ))}
              <button onClick={add} className="btn w-full mt-1">+ filter</button>
              {universeStatus && (
                <div className="mt-2 text-[11px] text-terminal-dim">{universeStatus}</div>
              )}
            </div>
            <div className="panel p-2 text-xs flex-1 overflow-y-auto">
              <div className="text-terminal-amber text-[10px] uppercase tracking-wider mb-2">
                Pre-built
              </div>
              {Object.entries(prebuilt).map(([key, p]) => (
                <div
                  key={key}
                  onClick={() => applyPrebuilt(key)}
                  className="cursor-pointer hover:text-terminal-amber py-1 border-b border-terminal-border"
                >
                  {p.name}
                </div>
              ))}
              <div className="text-terminal-amber text-[10px] uppercase tracking-wider mt-3 mb-2">
                Saved Screens
              </div>
              {saved.length === 0 && <div className="text-terminal-dim">None saved yet</div>}
              {saved.map((s) => (
                <div key={s.id} className="flex justify-between py-1 border-b border-terminal-border">
                  <span onClick={() => applySaved(s)} className="cursor-pointer hover:text-terminal-amber">{s.name}</span>
                  <button
                    onClick={async () => {
                      await api.screener.delete(s.id);
                      api.screener.saved().then((r) => setSaved(r.screens));
                    }}
                    className="text-terminal-red"
                  >×</button>
                </div>
              ))}
            </div>
          </div>

          {/* Results */}
          <div className="col-span-9 panel overflow-auto">
            {err && <div className="p-2 text-xs text-terminal-red">{err}</div>}
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="text-terminal-dim border-b border-terminal-border sticky top-0 bg-terminal-panelAlt">
                  <th className="text-left py-1 px-2">Symbol</th>
                  <th className="text-left py-1 px-2">Sector</th>
                  {COLUMNS.map((c) => (
                    <th key={c.key} className="text-right py-1 px-2">{c.label}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {results.map((r) => (
                  <tr
                    key={r.symbol}
                    onClick={() => onSelect(r.symbol)}
                    className="border-b border-terminal-border hover:bg-terminal-panelAlt cursor-pointer"
                  >
                    <td className="py-1 px-2 font-bold text-terminal-amber">{r.symbol}</td>
                    <td className="py-1 px-2 text-terminal-dim">{r.sector || "—"}</td>
                    {COLUMNS.map((c) => {
                      const v = (r as unknown as Record<string, number | null | string>)[c.key] as
                        | number
                        | null;
                      let s: string;
                      if (c.fmt === "compact") s = fmtCompact(v);
                      else if (c.fmt === "pct") s = v !== null && v !== undefined ? `${(v * 100).toFixed(2)}%` : "—";
                      else s = fmtNum(v);
                      return (
                        <td key={c.key} className="py-1 px-2 text-right num">{s}</td>
                      );
                    })}
                  </tr>
                ))}
                {results.length === 0 && (
                  <tr>
                    <td colSpan={COLUMNS.length + 2} className="text-center text-terminal-dim p-4">
                      No results. Try "Load Universe" first to populate fundamentals.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
