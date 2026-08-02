import { Watchlist } from "../panels/Watchlist";
import { Chart } from "../panels/Chart";
import { Fundamentals } from "../panels/Fundamentals";
import { QuotePanel } from "../panels/QuotePanel";
import { News } from "../panels/News";
import { useTerminal } from "../lib/terminal-context";

export default function Research() {
  const { symbol, setSymbol } = useTerminal();

  return (
    <div className="h-full grid grid-cols-12 gap-1 p-1">
      <aside className="col-span-2 h-full overflow-hidden">
        <Watchlist activeSymbol={symbol} onSelect={setSymbol} />
      </aside>
      {/* Explicit 60/40 grid rows. Using flex with proportional weights
          proved unreliable here — when the Fundamentals tab swapped to
          content with little intrinsic height (e.g. Statements with no
          data), the parent section's height was driven by content, so
          the flex pie shrank with it. A 2-row grid with [3fr_2fr]
          anchors each panel to a fixed fraction of the column height. */}
      <section className="col-span-7 h-full grid grid-rows-[3fr_2fr] gap-1 min-h-0">
        <Chart symbol={symbol} />
        <Fundamentals symbol={symbol} onSelect={setSymbol} />
      </section>
      <aside className="col-span-3 h-full flex flex-col gap-1 overflow-hidden">
        <QuotePanel symbol={symbol} onSelect={setSymbol} />
        <News symbol={symbol} />
      </aside>
    </div>
  );
}
