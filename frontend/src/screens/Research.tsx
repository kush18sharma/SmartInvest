import { Watchlist } from "../panels/Watchlist";
import { Chart } from "../panels/Chart";
import { Fundamentals } from "../panels/Fundamentals";
import { QuotePanel } from "../panels/QuotePanel";
import { News } from "../panels/News";
import { useTerminal } from "../lib/terminal-context";

export default function Research() {
  const { symbol, setSymbol } = useTerminal();

  return (
    // min-w-0 on every column: grid items default to min-width:auto, so a wide
    // child (the chart sizes itself from clientWidth) can push its own track
    // past 1fr and paint over the next column.
    <div className="h-full grid grid-cols-12 gap-1 p-1">
      <aside className="col-span-2 h-full min-w-0 overflow-hidden">
        <Watchlist activeSymbol={symbol} onSelect={setSymbol} />
      </aside>
      {/* Explicit 60/40 grid rows. Using flex with proportional weights
          proved unreliable here — when the Fundamentals tab swapped to
          content with little intrinsic height (e.g. Statements with no
          data), the parent section's height was driven by content, so
          the flex pie shrank with it. A 2-row grid with [3fr_2fr]
          anchors each panel to a fixed fraction of the column height. */}
      <section className="col-span-7 h-full grid grid-rows-[3fr_2fr] gap-1 min-h-0 min-w-0">
        <Chart symbol={symbol} />
        <Fundamentals symbol={symbol} onSelect={setSymbol} />
      </section>
      {/* Explicit 40/60 split. Both panels are h-full so they fill whatever
          box they are given; the proportions belong here, not in the panels. */}
      <aside className="col-span-3 h-full flex flex-col gap-1 min-h-0 min-w-0 overflow-hidden">
        <div className="flex-[2] min-h-0">
          <QuotePanel symbol={symbol} onSelect={setSymbol} />
        </div>
        <div className="flex-[3] min-h-0">
          <News symbol={symbol} />
        </div>
      </aside>
    </div>
  );
}
