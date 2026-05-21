import { useEffect, useState } from "react";
import { api, type WatchlistItem } from "../lib/api";
import { fmtCompact, fmtPct, colorClass } from "../lib/format";

interface Props {
  activeSymbol: string;
  onSelect: (sym: string) => void;
}

export function Watchlist({ activeSymbol, onSelect }: Props) {
  const [items, setItems] = useState<WatchlistItem[]>([]);
  const [adding, setAdding] = useState("");
  const [err, setErr] = useState<string | null>(null);

  async function load() {
    try {
      const r = await api.watchlist.list();
      setItems(r.items);
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  useEffect(() => {
    load();
    const t = setInterval(load, 60_000); // refresh every minute
    return () => clearInterval(t);
  }, []);

  async function add() {
    if (!adding.trim()) return;
    setErr(null);
    try {
      await api.watchlist.add(adding.trim().toUpperCase());
      setAdding("");
      load();
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  async function remove(id: number) {
    await api.watchlist.remove(id);
    load();
  }

  return (
    <div className="panel h-full flex flex-col overflow-hidden">
      <div className="panel-header">
        <span>Watchlist</span>
        <span className="text-terminal-dim">{items.length}</span>
      </div>
      <div className="p-1 border-b border-terminal-border flex gap-1">
        <input
          value={adding}
          onChange={(e) => setAdding(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && add()}
          placeholder="Add symbol"
          className="input flex-1"
          spellCheck={false}
        />
        <button onClick={add} className="btn-amber">+</button>
      </div>
      {err && <div className="px-2 py-1 text-xs text-terminal-red">{err}</div>}
      <div className="flex-1 overflow-y-auto">
        {items.map((it) => {
          const isActive = it.symbol === activeSymbol;
          return (
            <div
              key={it.id}
              onClick={() => onSelect(it.symbol)}
              className={`group px-2 py-1.5 cursor-pointer border-b border-terminal-border ${
                isActive ? "bg-terminal-border" : "hover:bg-terminal-panelAlt"
              }`}
            >
              <div className="flex justify-between items-center">
                <span className={`font-bold text-xs ${isActive ? "text-terminal-amber" : ""}`}>
                  {it.symbol}
                </span>
                <button
                  onClick={(e) => { e.stopPropagation(); remove(it.id); }}
                  className="opacity-0 group-hover:opacity-100 text-terminal-red text-xs px-1"
                  title="Remove"
                >
                  ×
                </button>
              </div>
              <div className="flex justify-between items-center text-xs num">
                <span>{it.last !== null ? it.last.toFixed(2) : "—"}</span>
                <span className={colorClass(it.change_pct)}>{fmtPct(it.change_pct)}</span>
              </div>
              <div className="flex justify-between text-[10px] text-terminal-dim num">
                <span>{it.currency}</span>
                <span>{fmtCompact(it.market_cap)}</span>
              </div>
            </div>
          );
        })}
        {items.length === 0 && (
          <div className="p-3 text-xs text-terminal-dim">
            Add tickers like AAPL, SPY, RELIANCE.NS, INFY.NS, BTC-USD
          </div>
        )}
      </div>
    </div>
  );
}
