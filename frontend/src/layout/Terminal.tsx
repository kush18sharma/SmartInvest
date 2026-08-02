import { Suspense, useEffect } from "react";
import { CommandBar } from "../components/CommandBar";
import { NAV_SCREENS, getScreen, screenForShortcut } from "../lib/screens";
import { TerminalProvider, useTerminal } from "../lib/terminal-context";

export function Terminal() {
  return (
    <TerminalProvider>
      <TerminalChrome />
    </TerminalProvider>
  );
}

function TerminalChrome() {
  const { screen, navigate } = useTerminal();

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (!e.altKey) return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      // Alt+N bindings rather than Cmd+K: we run in a browser tab, and Chrome
      // reserves Cmd+K for the omnibox.
      const match = screenForShortcut(e.key);
      if (match) navigate(match.id);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navigate]);

  const active = getScreen(screen);
  const ActiveScreen = active?.component;

  return (
    <div className="h-screen w-screen flex flex-col bg-terminal-bg text-terminal-text overflow-hidden">
      <header className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-terminal-border bg-terminal-panelAlt shrink-0">
        <div className="flex items-center gap-4 min-w-0">
          <span className="text-terminal-amber font-bold text-sm tracking-widest">INVESTSMART</span>
          <CommandBar />
        </div>
        <nav className="flex flex-wrap items-center justify-end gap-1 min-w-0">
          {NAV_SCREENS.map((s) => (
            <button
              key={s.id}
              onClick={() => navigate(s.id)}
              className={`btn ${screen === s.id ? "border-terminal-amber text-terminal-amber" : ""}`}
              title={s.shortcut ? `Alt+${s.shortcut}` : undefined}
            >
              {s.title}
            </button>
          ))}
        </nav>
      </header>

      <main className="flex-1 overflow-hidden">
        <Suspense fallback={<ScreenLoading title={active?.title} />}>
          {ActiveScreen ? <ActiveScreen /> : <UnknownScreen id={screen} />}
        </Suspense>
      </main>

      <footer className="px-3 py-1 border-t border-terminal-border text-xs text-terminal-dim flex justify-between">
        <span>Local-only • Data: yfinance + RSS • EOD/15-min delayed</span>
        <span>{new Date().toLocaleString()}</span>
      </footer>
    </div>
  );
}

function ScreenLoading({ title }: { title?: string }) {
  return (
    <div className="h-full flex items-center justify-center text-terminal-dim text-xs">
      Loading {title ?? "screen"}…
    </div>
  );
}

function UnknownScreen({ id }: { id: string }) {
  return (
    <div className="h-full flex items-center justify-center text-terminal-red text-xs">
      No screen registered for "{id}"
    </div>
  );
}
