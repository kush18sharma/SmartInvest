import { useState, type ReactNode } from "react";
import { AddSymbols, type AddOutcome } from "../components/AddSymbols";
import { useElementSize } from "../hooks/useElementSize";
import type { MarketRow } from "../lib/api-ext";
import { colorClass, fmtPctSigned, fmtPrice, fmtSigned } from "../lib/format";

interface Props {
  title: string;
  rows: MarketRow[];
  activeSymbol?: string;
  onSelect: (symbol: string) => void;
  /**
   * Takes the raw box contents — one symbol or a pasted list — and reports
   * back anything it declined. Omit either handler to make the block
   * read-only.
   */
  onAdd?: (symbols: string) => Promise<AddOutcome | void>;
  onRemove?: (row: MarketRow) => void;
  onRefresh?: () => void;
  loading?: boolean;
  error?: string | null;
  /** Shown in the add box. Defaults to the multi-asset boards' examples. */
  addHint?: string;
  /** Shown when the block has no symbols yet. */
  emptyHint?: string;
}

interface Column {
  key: string;
  header: string;
  /** CSS width, or undefined to absorb whatever the numbers leave over. */
  width?: string;
  cell: (row: MarketRow) => ReactNode;
  className?: (row: MarketRow) => string;
}

// Widths at which a column stops earning its space. Symbol and last price are
// the two things worth keeping at every size.
const SHOW_RANGE_ABOVE = 520;
const SHOW_CHANGE_ABOVE = 320;

/**
 * Numeric columns are sized in characters, not percentages: '64,362.02' takes
 * the same space in a third-width block as in a full-width one, and a
 * percentage that fits one board clips another. The name column takes the
 * remainder, so it is the only thing that gives as the panel narrows.
 */
const num = (chars: number) => `calc(${chars}ch + 0.5rem)`;

/**
 * One quote board: the shared building block of both Home and Markets.
 *
 * Rows come from the caller rather than a hook of their own, because a screen
 * fetches all of its blocks in a single batched request — a per-block query
 * would turn one round-trip into nine.
 */
export function MarketTable({
  title,
  rows,
  activeSymbol,
  onSelect,
  onAdd,
  onRemove,
  onRefresh,
  loading = false,
  error = null,
  addHint = "One or more symbols: ^KS11, EURJPY=X, NVDA",
  emptyHint = "No symbols in this block.",
}: Props) {
  const [ref, { width }] = useElementSize<HTMLDivElement>();
  const [adding, setAdding] = useState(false);

  const columns = visibleColumns(width);

  return (
    <div ref={ref} className="panel flex flex-col h-full min-w-0 overflow-hidden">
      <div className="panel-header">
        <span className="truncate">{title}</span>
        <span className="flex items-center gap-2 shrink-0">
          <span className="text-terminal-dim normal-case">{rows.length}</span>
          {onAdd && (
            <button
              onClick={() => setAdding((a) => !a)}
              className="text-terminal-dim hover:text-terminal-amber"
              title="Add symbol"
            >
              +
            </button>
          )}
          {onRefresh && (
            <button
              onClick={onRefresh}
              className={`hover:text-terminal-amber ${
                loading ? "text-terminal-amber animate-pulse" : "text-terminal-dim"
              }`}
              title="Refresh"
            >
              ↻
            </button>
          )}
        </span>
      </div>

      {adding && onAdd && (
        <AddSymbols
          onAdd={onAdd}
          onClose={() => setAdding(false)}
          placeholder={addHint}
        />
      )}
      {error && (
        <div className="px-2 py-1 text-[11px] text-terminal-red break-words">
          {error}
        </div>
      )}

      <div className="flex-1 min-h-0 overflow-y-auto">
        <table className="w-full table-fixed text-xs">
          <colgroup>
            {columns.map((c) => (
              <col key={c.key} style={{ width: c.width }} />
            ))}
            {onRemove && <col style={{ width: "1.25rem" }} />}
          </colgroup>
          <thead className="sticky top-0 bg-terminal-panelAlt text-terminal-dim">
            <tr className="text-[10px] uppercase tracking-wider">
              {columns.map((c) => (
                <th
                  key={c.key}
                  className={`font-normal py-1 ${
                    c.key === "name" ? "text-left px-2" : "text-right px-1"
                  }`}
                >
                  {c.header}
                </th>
              ))}
              {onRemove && <th />}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const isActive = row.symbol === activeSymbol;
              return (
                <tr
                  key={row.id}
                  onClick={() => onSelect(row.symbol)}
                  title={row.symbol}
                  className={`group cursor-pointer border-b border-terminal-border ${
                    isActive ? "bg-terminal-border" : "hover:bg-terminal-panelAlt"
                  }`}
                >
                  {columns.map((c) => (
                    <td
                      key={c.key}
                      className={`py-1 truncate ${
                        c.key === "name"
                          ? `px-2 ${isActive ? "text-terminal-amber" : ""}`
                          : "px-1 text-right num"
                      } ${c.className?.(row) ?? ""}`}
                    >
                      {c.cell(row)}
                    </td>
                  ))}
                  {onRemove && (
                    <td className="pr-1 text-right">
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          onRemove(row);
                        }}
                        className="opacity-0 group-hover:opacity-100 text-terminal-red"
                        title={`Remove ${row.symbol}`}
                      >
                        ×
                      </button>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
        {rows.length === 0 && (
          <div className="p-3 text-xs text-terminal-dim">
            {loading ? "Loading…" : emptyHint}
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * The columns that fit.
 *
 * A width of 0 is measured-before-first-paint; treat it as wide so the first
 * frame is the full table rather than a stripped one that then expands.
 */
function visibleColumns(width: number): Column[] {
  const measured = width === 0 ? Infinity : width;
  const showRange = measured > SHOW_RANGE_ABOVE;
  const showChange = measured > SHOW_CHANGE_ABOVE;

  const columns: Column[] = [
    { key: "name", header: "Name", cell: (r) => r.label },
    { key: "last", header: "Last", width: num(9), cell: (r) => fmtPrice(r.last) },
  ];

  if (showChange) {
    columns.push({
      key: "change",
      header: "Chg",
      width: num(8),
      cell: (r) => fmtSigned(r.change),
      className: (r) => colorClass(r.change),
    });
  }

  columns.push({
    key: "change_pct",
    header: "Chg%",
    width: num(8),
    cell: (r) => fmtPctSigned(r.change_pct),
    className: (r) => colorClass(r.change_pct),
  });

  if (showRange) {
    columns.push(
      {
        key: "high",
        header: "High",
        width: num(9),
        cell: (r) => fmtPrice(r.high),
        className: () => "text-terminal-dim",
      },
      {
        key: "low",
        header: "Low",
        width: num(9),
        cell: (r) => fmtPrice(r.low),
        className: () => "text-terminal-dim",
      }
    );
  }

  return columns;
}
