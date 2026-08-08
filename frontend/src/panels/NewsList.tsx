import type { NewsItem } from "../lib/api";

interface Props {
  items: NewsItem[];
  error?: string | null;
  loading?: boolean;
}

/** The headline rows themselves, so the News screen and Home render identically. */
export function NewsList({ items, error = null, loading = false }: Props) {
  if (error) return <div className="p-2 text-xs text-terminal-red">{error}</div>;
  if (items.length === 0) {
    return (
      <div className="p-2 text-xs text-terminal-dim">
        {loading ? "Loading…" : "No headlines"}
      </div>
    );
  }

  return (
    <>
      {items.map((n, i) => (
        <a
          key={`${n.link}-${i}`}
          href={n.link}
          target="_blank"
          rel="noopener noreferrer"
          className="block px-2 py-1.5 border-b border-terminal-border hover:bg-terminal-panelAlt"
        >
          <div className="text-xs text-terminal-text">{n.title}</div>
          <div className="text-[10px] text-terminal-dim flex justify-between gap-2">
            <span className="truncate">{n.source}</span>
            <span className="shrink-0">{n.published}</span>
          </div>
        </a>
      ))}
    </>
  );
}
