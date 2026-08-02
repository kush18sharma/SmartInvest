import { useState } from "react";
import { useMarketNews, useTickerNews } from "../lib/queries";

interface Props {
  symbol?: string;
}

export function News({ symbol }: Props) {
  const [region, setRegion] = useState<"US" | "INDIA">("US");

  // Exactly one of these runs; the other is disabled and stays idle.
  const tickerNews = useTickerNews(symbol ?? "", 25, { enabled: !!symbol });
  const marketNews = useMarketNews(region, 25, { enabled: !symbol });

  const active = symbol ? tickerNews : marketNews;
  const items = active.data?.items ?? [];
  const err = active.error ? (active.error as Error).message : null;

  return (
    // Fills whatever box the parent gives it. Sizing is the parent's call —
    // this panel is used both as a column in Research and as a whole screen.
    <div className="panel h-full flex flex-col min-h-0">
      <div className="panel-header">
        <span>News {symbol ? `— ${symbol}` : ""}</span>
        {!symbol && (
          <div className="flex gap-1">
            <button
              onClick={() => setRegion("US")}
              className={`btn ${region === "US" ? "border-terminal-amber text-terminal-amber" : ""}`}
            >US</button>
            <button
              onClick={() => setRegion("INDIA")}
              className={`btn ${region === "INDIA" ? "border-terminal-amber text-terminal-amber" : ""}`}
            >India</button>
          </div>
        )}
      </div>
      <div className="flex-1 overflow-y-auto">
        {err && <div className="p-2 text-xs text-terminal-red">{err}</div>}
        {items.length === 0 && !err && (
          <div className="p-2 text-xs text-terminal-dim">No headlines</div>
        )}
        {items.map((n, i) => (
          <a
            key={i}
            href={n.link}
            target="_blank"
            rel="noopener noreferrer"
            className="block px-2 py-1.5 border-b border-terminal-border hover:bg-terminal-panelAlt"
          >
            <div className="text-xs text-terminal-text">{n.title}</div>
            <div className="text-[10px] text-terminal-dim flex justify-between">
              <span>{n.source}</span>
              <span>{n.published}</span>
            </div>
          </a>
        ))}
      </div>
    </div>
  );
}
