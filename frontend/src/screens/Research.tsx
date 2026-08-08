import { Chart } from "../panels/Chart";
import { Fundamentals } from "../panels/Fundamentals";
import { News } from "../panels/News";
import { QuotePanel } from "../panels/QuotePanel";
import { Watchlist } from "../panels/Watchlist";
import { useTerminal } from "../lib/terminal-context";

/**
 * Everything about one company on one screen: watchlist rail, chart over
 * fundamentals, quote over that company's headlines.
 *
 * Below 1280px the three columns stop being columns and the screen becomes a
 * single scrolling stack — a 2/12 watchlist rail on a laptop half-screen is
 * narrower than the tickers it lists.
 */
export default function Research() {
  const { symbol, setSymbol } = useTerminal();

  return (
    // Two layouts in one tree: a scrolling flex column, becoming a 12-column
    // grid at xl. The stacked half is flex rather than a one-column grid
    // because auto grid rows inside a fixed-height container get compressed
    // below their content, and the panels then overlap each other.
    //
    // min-w-0 on every column: grid items default to min-width:auto, so a wide
    // child (the chart sizes itself from clientWidth) can push its own track
    // past 1fr and paint over the next column.
    <div className="h-full flex flex-col xl:grid xl:grid-cols-12 gap-1 p-1 overflow-y-auto xl:overflow-hidden">
      <aside className="h-56 shrink-0 xl:h-full xl:col-span-2 min-w-0 overflow-hidden">
        <Watchlist activeSymbol={symbol} onSelect={setSymbol} />
      </aside>
      {/* Explicit 60/40 grid rows. Using flex with proportional weights
          proved unreliable here — when the Fundamentals tab swapped to
          content with little intrinsic height (e.g. Statements with no
          data), the parent section's height was driven by content, so
          the flex pie shrank with it. A 2-row grid with [3fr_2fr]
          anchors each panel to a fixed fraction of the column height. */}
      <section className="shrink-0 xl:col-span-7 xl:h-full grid gap-1 grid-rows-[380px_460px] xl:grid-rows-[3fr_2fr] min-h-0 min-w-0">
        <Chart symbol={symbol} />
        <Fundamentals symbol={symbol} onSelect={setSymbol} />
      </section>
      {/* Explicit 40/60 split. Both panels are h-full so they fill whatever
          box they are given; the proportions belong here, not in the panels. */}
      <aside className="shrink-0 xl:col-span-3 xl:h-full grid gap-1 grid-rows-[300px_360px] xl:grid-rows-[2fr_3fr] min-h-0 min-w-0">
        <div className="min-h-0">
          <QuotePanel symbol={symbol} onSelect={setSymbol} />
        </div>
        <div className="min-h-0">
          <News symbol={symbol} />
        </div>
      </aside>
    </div>
  );
}
