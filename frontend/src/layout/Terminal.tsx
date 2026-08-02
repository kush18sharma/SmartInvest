import { useEffect, useState } from "react";
import { Watchlist } from "../panels/Watchlist";
import { Chart } from "../panels/Chart";
import { QuotePanel } from "../panels/QuotePanel";
import { Fundamentals } from "../panels/Fundamentals";
import { Portfolio } from "../panels/Portfolio";
import { Screener } from "../panels/Screener";
import { News } from "../panels/News";
import { Alerts } from "../panels/Alerts";
import { Earnings } from "../panels/Earnings";
import { Dependencies } from "../panels/Dependencies";
import { CommandBar } from "../components/CommandBar";

type View = "research" | "portfolio" | "screener" | "news" | "alerts" | "earnings" | "dependencies";

export function Terminal() {
  const [symbol, setSymbol] = useState<string>("AAPL");
  const [view, setView] = useState<View>("research");

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (e.altKey && e.key === "1") setView("research");
      if (e.altKey && e.key === "2") setView("portfolio");
      if (e.altKey && e.key === "3") setView("screener");
      if (e.altKey && e.key === "4") setView("news");
      if (e.altKey && e.key === "5") setView("alerts");
      if (e.altKey && e.key === "6") setView("earnings");
      if (e.altKey && e.key === "7") setView("dependencies");
    }
    window.addEventListener("keydown", onKey);
    // Cross-panel navigation: child panels (e.g. Fundamentals → "view as graph")
    // can request a view switch without us having to thread callbacks through
    // every level.
    function onNavigate(e: Event) {
      const detail = (e as CustomEvent).detail as { view?: View };
      if (detail?.view) setView(detail.view);
    }
    window.addEventListener("terminal:navigate", onNavigate as EventListener);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("terminal:navigate", onNavigate as EventListener);
    };
  }, []);

  return (
    <div className="h-screen w-screen flex flex-col bg-terminal-bg text-terminal-text overflow-hidden">
      <header className="flex items-center justify-between px-3 py-2 border-b border-terminal-border bg-terminal-panelAlt">
        <div className="flex items-center gap-4">
          <span className="text-terminal-amber font-bold text-sm tracking-widest">INVESTSMART</span>
          <CommandBar onSubmit={(s) => { setSymbol(s); setView("research"); }} />
        </div>
        <nav className="flex items-center gap-1">
          <NavBtn label="Research" active={view === "research"} onClick={() => setView("research")} hint="Alt+1" />
          <NavBtn label="Portfolio" active={view === "portfolio"} onClick={() => setView("portfolio")} hint="Alt+2" />
          <NavBtn label="Screener" active={view === "screener"} onClick={() => setView("screener")} hint="Alt+3" />
          <NavBtn label="News" active={view === "news"} onClick={() => setView("news")} hint="Alt+4" />
          <NavBtn label="Alerts" active={view === "alerts"} onClick={() => setView("alerts")} hint="Alt+5" />
          <NavBtn label="Earnings" active={view === "earnings"} onClick={() => setView("earnings")} hint="Alt+6" />
          <NavBtn label="Dependencies" active={view === "dependencies"} onClick={() => setView("dependencies")} hint="Alt+7" />
        </nav>
      </header>

      <main className="flex-1 overflow-hidden">
        {view === "research" && (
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
        )}
        {view === "portfolio" && <Portfolio />}
        {view === "screener" && <Screener onSelect={(s) => { setSymbol(s); setView("research"); }} />}
        {view === "news" && (
          <div className="h-full p-1">
            <News />
          </div>
        )}
        {view === "alerts" && <Alerts />}
        {view === "earnings" && (
          <div className="h-full p-1">
            <Earnings onSelect={(s) => { setSymbol(s); setView("research"); }} />
          </div>
        )}
        {view === "dependencies" && (
          <Dependencies
            symbol={symbol}
            onSelect={setSymbol}
            onOpenResearch={(s) => {
              if (s) setSymbol(s);
              setView("research");
            }}
          />
        )}
      </main>

      <footer className="px-3 py-1 border-t border-terminal-border text-xs text-terminal-dim flex justify-between">
        <span>Local-only • Data: yfinance + RSS • EOD/15-min delayed</span>
        <span>{new Date().toLocaleString()}</span>
      </footer>
    </div>
  );
}

function NavBtn({
  label,
  active,
  onClick,
  hint,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
  hint?: string;
}) {
  return (
    <button
      onClick={onClick}
      className={`btn ${active ? "border-terminal-amber text-terminal-amber" : ""}`}
      title={hint}
    >
      {label}
    </button>
  );
}
