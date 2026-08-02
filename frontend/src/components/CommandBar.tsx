import { useEffect, useRef, useState } from "react";
import { useSearch } from "../lib/queries";
import { useDebounce } from "../hooks/useDebounce";
import { useTerminal } from "../lib/terminal-context";

export function CommandBar() {
  const { navigate } = useTerminal();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const debounced = useDebounce(q, 250);

  // Repeating a search the user already ran is served from cache, so
  // backspacing through a query does not refire requests.
  const results = useSearch(debounced.trim(), 8).data?.results ?? [];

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
  }, [debounced]);

  function commit(sym: string) {
    navigate("research", sym);
    setQ("");
    setOpen(false);
    inputRef.current?.blur();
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
          if (e.key === "Enter") {
            if (results.length > 0) commit(results[active].symbol);
            else if (q.trim()) commit(q.trim());
          }
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setActive((a) => Math.min(a + 1, results.length - 1));
          }
          if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((a) => Math.max(a - 1, 0));
          }
          if (e.key === "Escape") inputRef.current?.blur();
        }}
        placeholder="Search ticker (AAPL, RELIANCE.NS, TCS.BO) — press /"
        className="input w-full"
        spellCheck={false}
        autoComplete="off"
      />
      {open && results.length > 0 && (
        <div className="absolute z-50 mt-1 w-full min-w-[280px] panel max-h-80 overflow-y-auto">
          {results.map((r, i) => (
            <div
              key={`${r.symbol}-${i}`}
              onMouseDown={() => commit(r.symbol)}
              className={`px-2 py-1.5 text-xs cursor-pointer flex justify-between items-center ${
                i === active ? "bg-terminal-border text-terminal-amber" : "hover:bg-terminal-border"
              }`}
            >
              <span>
                <span className="text-terminal-amber font-bold">{r.symbol}</span>{" "}
                <span className="text-terminal-dim">— {r.name}</span>
              </span>
              <span className="text-terminal-dim">{r.exchange}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
