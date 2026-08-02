import { useState } from "react";
import { useAddToWatchlist, useRemoveFromWatchlist, useWatchlist } from "../lib/queries";
import { fmtCompact, fmtPct, colorClass } from "../lib/format";

interface Props {
  activeSymbol: string;
  onSelect: (sym: string) => void;
}

export function Watchlist({ activeSymbol, onSelect }: Props) {
  const [adding, setAdding] = useState("");
  const [addErr, setAddErr] = useState<string | null>(null);

  // Refetches on a 60s interval and after either mutation, so there is no
  // manual reload to call from the handlers below.
  const { data, error } = useWatchlist();
  const items = data?.items ?? [];

  const addMutation = useAddToWatchlist();
  const removeMutation = useRemoveFromWatchlist();

  const err = addErr ?? (error ? (error as Error).message : null);

  async function add() {
    const symbol = adding.trim().toUpperCase();
    if (!symbol) return;
    setAddErr(null);
    try {
      await addMutation.mutateAsync({ symbol });
      setAdding("");
    } catch (e) {
      setAddErr((e as Error).message);
    }
  }

  function remove(id: number) {
    removeMutation.mutate(id);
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
