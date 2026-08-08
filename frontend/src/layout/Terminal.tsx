import { Suspense, useEffect } from "react";
import { ActiveSymbol } from "../components/ActiveSymbol";
import { CommandBar } from "../components/CommandBar";
import { TickerTape } from "../components/TickerTape";
import { SCREENS, getScreen, screenForShortcut } from "../lib/screens";
import { TerminalProvider, useTerminal } from "../lib/terminal-context";

export function Terminal() {
  return (
    <TerminalProvider>
      <TerminalChrome />
    </TerminalProvider>
  );
}

function TerminalChrome() {
  const { screen, symbol, navigate } = useTerminal();

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (!e.altKey) return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      // Alt+N rather than Cmd+K: we run in a browser tab, and Chrome reserves
      // Cmd+K for the omnibox. Matching is on e.code because macOS turns
      // Alt+key into a composed character.
      const match = screenForShortcut(e.code);
      if (match) {
        e.preventDefault();
        navigate(match.id);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navigate]);

  const active = getScreen(screen);
  const ActiveScreen = active?.component;

  return (
    <div className="h-screen w-screen flex flex-col bg-terminal-bg text-terminal-text overflow-hidden">
      <header className="shrink-0 border-b border-terminal-border bg-terminal-panelAlt">
        <div className="flex flex-wrap items-center gap-3 px-3 py-2">
          <span className="text-terminal-amber font-bold text-sm tracking-widest">
            INVESTSMART
          </span>
          <CommandBar />
          {/* The symbol drives Research, Paper Trading and Dependencies, which
              you may not be looking at — worth showing from every screen. */}
          <ActiveSymbol symbol={symbol} />
        </div>
        {/* One tab per section, and the section owns the whole work area. Scrolls
            sideways rather than wrapping so the strip stays one row deep. */}
        <nav className="flex items-stretch px-1 overflow-x-auto border-t border-terminal-border">
          {SCREENS.map((s) => (
            <button
              key={s.id}
              onClick={() => navigate(s.id)}
              className={`tab shrink-0 whitespace-nowrap ${
                screen === s.id ? "tab-active" : ""
              }`}
              title={s.shortcut ? `${s.title} (Alt+${s.shortcut})` : s.title}
            >
              {s.title}
            </button>
          ))}
        </nav>
        {/* Below the tabs rather than above them: the tabs are how you move
            around and should stay closest to the work area's edge. */}
        <TickerTape />
      </header>

      <main className="flex-1 min-h-0 overflow-hidden">
        <Suspense fallback={<ScreenMessage>Loading {active?.title ?? "screen"}…</ScreenMessage>}>
          {ActiveScreen ? (
            <ActiveScreen />
          ) : (
            <ScreenMessage tone="error">No screen registered for "{screen}"</ScreenMessage>
          )}
        </Suspense>
      </main>

      <footer className="px-3 py-1 border-t border-terminal-border text-xs text-terminal-dim flex justify-between shrink-0">
        {/* The delay caveat moved to the ticker strip, where it sits above the
            numbers it qualifies rather than at the bottom of the window. */}
        <span>Local-only • Data: yfinance + RSS</span>
        <span>{new Date().toLocaleString()}</span>
      </footer>
    </div>
  );
}

function ScreenMessage({
  children,
  tone = "dim",
}: {
  children: React.ReactNode;
  tone?: "dim" | "error";
}) {
  return (
    <div
      className={`h-full flex items-center justify-center text-xs ${
        tone === "error" ? "text-terminal-red" : "text-terminal-dim"
      }`}
    >
      {children}
    </div>
  );
}
