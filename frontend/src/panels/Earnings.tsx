import { useState } from "react";
import { AddSymbols } from "../components/AddSymbols";
import type { EarningsItem } from "../lib/api-ext";
import {
  useAddBlockSymbols,
  useEarningsCalendar,
  useRemoveBlockSymbol,
} from "../lib/queries";
import { fmtCompact, fmtNum } from "../lib/format";

interface Props {
  onSelect?: (symbol: string) => void;
  activeSymbol?: string;
  /** How far ahead to look on first render. */
  defaultDays?: number;
  /**
   * Trades the revenue column and the row of window buttons for a single
   * select. The Home widget is a glance — which of my tickers reports next —
   * while the screen is the place to work through the detail.
   */
  compact?: boolean;
}

const WINDOWS = [7, 14, 30, 60, 90, 180];

/** The calendar keeps its own list, so it can follow names the watchlist does not. */
const BLOCK = "earnings";

export function Earnings({
  onSelect,
  activeSymbol,
  defaultDays = 30,
  compact = false,
}: Props) {
  const [days, setDays] = useState(defaultDays);
  const [adding, setAdding] = useState(false);

  const { data, error, isLoading, isFetching, refetch } = useEarningsCalendar(days);
  const addSymbols = useAddBlockSymbols();
  const removeSymbol = useRemoveBlockSymbol();

  const items = data?.items ?? [];
  const others = data?.others ?? [];
  const err = error ? (error as Error).message : null;

  const drop = (item: EarningsItem) =>
    removeSymbol.mutate({ block: BLOCK, itemId: item.id });

  return (
    <div className="panel h-full flex flex-col min-w-0 overflow-hidden">
      <div className="panel-header">
        <span className="truncate">Earnings Calendar</span>
        <div className="flex items-center gap-2 text-xs shrink-0">
          {compact ? (
            <select
              value={days}
              onChange={(e) => setDays(Number(e.target.value))}
              className="input py-0.5 normal-case"
              title="How far ahead to look"
            >
              {WINDOWS.map((d) => (
                <option key={d} value={d}>
                  next {d}d
                </option>
              ))}
            </select>
          ) : (
            <>
              <span className="text-terminal-dim">Window:</span>
              {WINDOWS.map((d) => (
                <button
                  key={d}
                  onClick={() => setDays(d)}
                  className={`btn ${
                    days === d ? "border-terminal-amber text-terminal-amber" : ""
                  }`}
                >
                  {d}d
                </button>
              ))}
            </>
          )}
          <button
            onClick={() => setAdding((a) => !a)}
            className="text-terminal-dim hover:text-terminal-amber"
            title="Track another ticker"
          >
            +
          </button>
          <button
            onClick={() => refetch()}
            className={`hover:text-terminal-amber ${
              isFetching ? "text-terminal-amber animate-pulse" : "text-terminal-dim"
            }`}
            title="Refresh"
          >
            ↻
          </button>
        </div>
      </div>

      {adding && (
        <AddSymbols
          onAdd={(symbols) => addSymbols.mutateAsync({ block: BLOCK, symbols })}
          onClose={() => setAdding(false)}
          placeholder="AAPL, MSFT, RELIANCE.NS — comma separated"
        />
      )}
      {err && <div className="px-2 py-1 text-[11px] text-terminal-red">{err}</div>}

      <div className="flex-1 min-h-0 overflow-y-auto">
        <table className="w-full table-fixed text-xs">
          <colgroup>
            <col style={{ width: "7rem" }} />
            {/* Name has no width: it absorbs the slack, so the dates and
                numbers stay a tidy block on the right at any panel size. */}
            <col />
            <col style={{ width: "8rem" }} />
            <col style={{ width: "7rem" }} />
            <col style={{ width: "5.5rem" }} />
            <col style={{ width: "6rem" }} />
            {!compact && <col style={{ width: "7rem" }} />}
            <col style={{ width: "1.25rem" }} />
          </colgroup>
          <thead className="sticky top-0 bg-terminal-panelAlt text-terminal-dim">
            <tr className="text-[10px] uppercase tracking-wider">
              <th className="font-normal text-left py-1 px-2">Symbol</th>
              <th className="font-normal text-left py-1 px-2">Name</th>
              <th className="font-normal text-left py-1 px-2">Date</th>
              <th className="font-normal text-left py-1 px-2">Time</th>
              <th className="font-normal text-right py-1 px-2">In</th>
              <th className="font-normal text-right py-1 px-2">EPS Est</th>
              {!compact && <th className="font-normal text-right py-1 px-2">Rev Est</th>}
              <th />
            </tr>
          </thead>
          <tbody>
            {items.map((it) => (
              <Row
                key={it.symbol}
                item={it}
                compact={compact}
                isActive={it.symbol === activeSymbol}
                onSelect={onSelect}
                onRemove={drop}
              />
            ))}
          </tbody>
        </table>

        {items.length === 0 && (
          <div className="p-3 text-xs text-terminal-dim">
            {isLoading ? "Loading…" : emptyMessage(days, data?.tracked ?? 0)}
          </div>
        )}
      </div>

      {others.length > 0 && (
        <div className="px-2 py-1 border-t border-terminal-border text-[10px] shrink-0 flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-terminal-dim">No date within {days}d:</span>
          {others.map((o) => (
            <span key={o.symbol} className="group flex items-center gap-1">
              <button
                onClick={() => onSelect?.(o.symbol)}
                className={`hover:text-terminal-amber ${
                  o.symbol === activeSymbol ? "text-terminal-amber" : ""
                }`}
                title={
                  o.local_date
                    ? `Reports ${fmtDate(o.local_date)}, past the window`
                    : "No date published yet"
                }
              >
                {o.symbol}
              </button>
              <button
                onClick={() => drop(o)}
                className="opacity-0 group-hover:opacity-100 text-terminal-red"
                title={`Stop tracking ${o.symbol}`}
              >
                ×
              </button>
            </span>
          ))}
        </div>
      )}

      <div className="px-2 py-1 border-t border-terminal-border text-[10px] text-terminal-dim shrink-0">
        Its own list, not the watchlist. Times are the exchange's own.{" "}
        <span className="text-terminal-amber">est</span> marks a projected date,
        not one the company has confirmed. Cached 6h.
      </div>
    </div>
  );
}

function Row({
  item,
  compact,
  isActive,
  onSelect,
  onRemove,
}: {
  item: EarningsItem;
  compact: boolean;
  isActive: boolean;
  onSelect?: (symbol: string) => void;
  onRemove: (item: EarningsItem) => void;
}) {
  return (
    <tr
      onClick={() => onSelect?.(item.symbol)}
      title={item.name ?? item.symbol}
      className={`group border-b border-terminal-border cursor-pointer ${
        isActive ? "bg-terminal-border" : "hover:bg-terminal-panelAlt"
      }`}
    >
      <td
        className={`py-1 px-2 font-bold truncate ${
          isActive ? "text-terminal-amber" : ""
        }`}
      >
        {item.symbol}
      </td>
      <td className="py-1 px-2 truncate text-terminal-dim">{item.name || "—"}</td>
      <td className="py-1 px-2 truncate">
        {fmtDate(item.local_date)}
        {item.is_estimate && (
          <span className="ml-1 text-[10px] text-terminal-amber" title="Projected by Yahoo, not confirmed by the company">
            est
          </span>
        )}
      </td>
      <td className="py-1 px-2 truncate num text-terminal-dim">
        {item.local_time ? `${item.local_time} ${item.tz_abbrev ?? ""}`.trim() : "—"}
      </td>
      <td
        className={`py-1 px-2 text-right num ${
          (item.days_until ?? 99) <= 7 ? "text-terminal-amber" : ""
        }`}
      >
        {fmtCountdown(item.days_until)}
      </td>
      <td className="py-1 px-2 text-right num">{fmtNum(item.eps_estimate)}</td>
      {!compact && (
        <td className="py-1 px-2 text-right num">{fmtCompact(item.revenue_estimate)}</td>
      )}
      <td className="pr-1 text-right">
        <button
          onClick={(e) => {
            e.stopPropagation();
            onRemove(item);
          }}
          className="opacity-0 group-hover:opacity-100 text-terminal-red"
          title={`Stop tracking ${item.symbol}`}
        >
          ×
        </button>
      </td>
    </tr>
  );
}

function emptyMessage(days: number, tracked: number): string {
  if (tracked === 0) {
    return "Nothing tracked yet. Add tickers with + to see when they next report.";
  }
  return `None of your ${tracked} tickers report in the next ${days} days. Widen the window to look further out.`;
}

/**
 * Parsed by hand rather than through `new Date(iso)`: a bare "2026-10-29" is
 * treated as UTC midnight, which renders as the 28th anywhere west of London —
 * the exact off-by-one this widget exists to avoid.
 */
function fmtDate(iso: string | null): string {
  if (!iso) return "—";
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d) return iso;
  const when = new Date(y, m - 1, d);
  const sameYear = when.getFullYear() === new Date().getFullYear();
  return when.toLocaleDateString(undefined, {
    weekday: "short",
    day: "2-digit",
    month: "short",
    ...(sameYear ? {} : { year: "numeric" }),
  });
}

function fmtCountdown(days: number | null): string {
  if (days === null || days === undefined) return "—";
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  return `${days}d`;
}
