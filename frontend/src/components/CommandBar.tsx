import { useEffect, useRef, useState } from "react";
import { api, type SearchResult } from "../lib/api";
import { useDebounce } from "../hooks/useDebounce";

interface Props {
  onSubmit: (symbol: string) => void;
}

export function CommandBar({ onSubmit }: Props) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const debounced = useDebounce(q, 250);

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

  useEffect(() => {
    let cancel = false;
    if (!debounced.trim()) {
      setResults([]);
      return;
    }
    api
      .search(debounced.trim(), 8)
      .then((r) => {
        if (!cancel) {
          setResults(r.results);
          setActive(0);
        }
      })
      .catch(() => !cancel && setResults([]));
    return () => {
      cancel = true;
    };
  }, [debounced]);

  function commit(sym: string) {
    onSubmit(sym.toUpperCase());
    setQ("");
    setResults([]);
    setOpen(false);
    inputRef.current?.blur();
  }

  return (
    <div className="relative">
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
        className="input w-96"
        spellCheck={false}
        autoComplete="off"
      />
      {open && results.length > 0 && (
        <div className="absolute z-50 mt-1 w-96 panel max-h-80 overflow-y-auto">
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
