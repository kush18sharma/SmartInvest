import { useEffect, useMemo, useRef, useState } from "react";
import { useDebounce } from "../hooks/useDebounce";
import {
  placementLabel,
  screenSuggestions,
  symbolSearchTerm,
  type Suggestion,
} from "../lib/commands";
import { useSearch } from "../lib/queries";
import { getScreen } from "../lib/screens";
import { useTerminal } from "../lib/terminal-context";

export function CommandBar() {
  const { navigate, setSymbol, activeScreen } = useTerminal();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const debounced = useDebounce(q, 250);

  // Screens resolve locally and instantly; only the symbol half of the
  // dropdown is worth debouncing and sending to the backend.
  const screens = useMemo(() => screenSuggestions(q), [q]);
  // Repeating a search the user already ran is served from cache, so
  // backspacing through a query does not refire requests.
  const results = useSearch(symbolSearchTerm(debounced), 8).data?.results ?? [];

  const suggestions = useMemo<Suggestion[]>(
    () => [
      ...screens,
      ...results.map((r) => ({
        kind: "symbol" as const,
        symbol: r.symbol,
        name: r.name,
        exchange: r.exchange,
      })),
    ],
    [screens, results]
  );

  // Global '/' hotkey to focus
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (e.key === "/" || (e.key === "k" && (e.ctrlKey || e.metaKey))) {
        e.preventDefault();
        inputRef.current?.focus();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Reset the highlighted row whenever the result set changes underneath it.
  useEffect(() => {
    setActive(0);
  }, [q]);

  function dismiss() {
    setQ("");
    setOpen(false);
    inputRef.current?.blur();
  }

  function pickSymbol(symbol: string) {
    // Retargeting the screen the user is already looking at beats throwing a
    // new panel at them; only fall back to opening Chart when the focused
    // screen would not react to the symbol at all.
    const screen = activeScreen ? getScreen(activeScreen) : undefined;
    if (screen?.symbolScoped) setSymbol(symbol.toUpperCase());
    else navigate("chart", symbol);
    dismiss();
  }

  function run(suggestion: Suggestion) {
    if (suggestion.kind === "symbol") {
      pickSymbol(suggestion.symbol);
      return;
    }
    navigate(suggestion.screen.id, suggestion.symbol, suggestion.placement);
    dismiss();
  }

  function submit() {
    if (suggestions.length > 0) run(suggestions[active]);
    else if (q.trim()) pickSymbol(q.trim());
  }

  return (
    // A definite width rather than flex-1: flex line-breaking is decided from
    // hypothetical main sizes, so a flex-basis of 0 would tell the header it
    // always fits on one line and the nav would overflow instead of wrapping.
    <div className="relative w-[clamp(180px,30vw,24rem)]">
      <input
        ref={inputRef}
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (e.key === "Enter") submit();
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setActive((a) => Math.min(a + 1, suggestions.length - 1));
          }
          if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((a) => Math.max(a - 1, 0));
          }
          if (e.key === "Escape") inputRef.current?.blur();
        }}
        placeholder="Ticker or command (AAPL · fa · news add) — press /"
        className="input w-full"
        spellCheck={false}
        autoComplete="off"
      />
      {open && suggestions.length > 0 && (
        <div className="absolute z-50 mt-1 w-full min-w-[280px] panel max-h-80 overflow-y-auto">
          {suggestions.map((s, i) =>
            s.kind === "screen" ? (
              <Row key={`screen-${s.screen.id}`} active={i === active} onPick={() => run(s)}>
                <span className="truncate">
                  <span className="text-terminal-amber font-bold">{s.screen.title}</span>
                  {s.symbol && <span className="text-terminal-dim"> · {s.symbol}</span>}
                  {s.via && <span className="text-terminal-dim"> ({s.via})</span>}
                  {s.placement !== "tab" && (
                    <span className="text-terminal-dim"> {placementLabel(s.placement)}</span>
                  )}
                </span>
                <span className="text-terminal-dim shrink-0">
                  {s.screen.shortcut ? `Alt+${s.screen.shortcut}` : "screen"}
                </span>
              </Row>
            ) : (
              <Row key={`symbol-${s.symbol}-${i}`} active={i === active} onPick={() => run(s)}>
                <span className="truncate">
                  <span className="text-terminal-amber font-bold">{s.symbol}</span>{" "}
                  <span className="text-terminal-dim">— {s.name}</span>
                </span>
                <span className="text-terminal-dim shrink-0">{s.exchange}</span>
              </Row>
            )
          )}
        </div>
      )}
    </div>
  );
}

function Row({
  active,
  onPick,
  children,
}: {
  active: boolean;
  onPick: () => void;
  children: React.ReactNode;
}) {
  return (
    <div
      // mousedown, not click: the input's blur handler closes the dropdown
      // before a click would ever land.
      onMouseDown={onPick}
      className={`px-2 py-1.5 text-xs cursor-pointer flex justify-between items-center gap-2 ${
        active ? "bg-terminal-border text-terminal-amber" : "hover:bg-terminal-border"
      }`}
    >
      {children}
    </div>
  );
}
