import { useState } from "react";
import type { NewsRegion } from "../lib/api";
import { useMarketNews, useTickerNews } from "../lib/queries";
import { NewsList } from "./NewsList";

interface Props {
  symbol?: string;
}

const REGIONS: NewsRegion[] = ["WORLD", "US", "INDIA"];

export function News({ symbol }: Props) {
  const [region, setRegion] = useState<NewsRegion>("WORLD");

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
            {REGIONS.map((r) => (
              <button
                key={r}
                onClick={() => setRegion(r)}
                className={`btn ${
                  region === r ? "border-terminal-amber text-terminal-amber" : ""
                }`}
              >
                {r}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="flex-1 overflow-y-auto">
        <NewsList items={items} error={err} loading={active.isLoading} />
      </div>
    </div>
  );
}
