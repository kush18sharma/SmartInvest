import { useState } from "react";
import type { NewsRegion } from "../lib/api";
import { useMarketNews } from "../lib/queries";
import { NewsList } from "./NewsList";

const REGIONS: NewsRegion[] = ["WORLD", "US", "INDIA"];

/**
 * Headlines by region.
 *
 * The News screen's panel does this too, but it flips to a single ticker's
 * coverage when given a symbol. This one is always the market, which is what a
 * dashboard tile wants: it should not change subject because you clicked a row
 * in the board next to it.
 */
export function MarketNews() {
  const [region, setRegion] = useState<NewsRegion>("WORLD");
  const news = useMarketNews(region, 20);

  return (
    <div className="panel h-full min-w-0 flex flex-col overflow-hidden">
      <div className="panel-header">
        <span>Market News</span>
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
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto">
        <NewsList
          items={news.data?.items ?? []}
          error={news.error ? (news.error as Error).message : null}
          loading={news.isLoading}
        />
      </div>
    </div>
  );
}
