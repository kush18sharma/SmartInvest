import { useEffect, useState } from "react";
import { api, type NewsItem } from "../lib/api";

interface Props {
  symbol?: string;
}

export function News({ symbol }: Props) {
  const [items, setItems] = useState<NewsItem[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [region, setRegion] = useState<"US" | "INDIA">("US");

  useEffect(() => {
    setErr(null);
    const p = symbol
      ? api.news.ticker(symbol, 25).then((r) => r.items)
      : api.news.market(region, 25).then((r) => r.items);
    p.then(setItems).catch((e) => setErr(e.message));
  }, [symbol, region]);

  return (
    <div className="panel flex-1 flex flex-col min-h-0">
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
