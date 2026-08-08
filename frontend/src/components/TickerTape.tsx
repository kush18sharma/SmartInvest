import type { MarketRow } from "../lib/api-ext";
import { colorClass, fmtPctSigned, fmtPrice } from "../lib/format";
import { useSharedBoard } from "../lib/queries";
import { useTerminal } from "../lib/terminal-context";

/** Seconds each entry takes to cross, so the speed is the same whether the tape
 *  carries twelve names or forty. */
const SECONDS_PER_ITEM = 2.6;

/**
 * The strip under the tabs: world indices, then the watchlist, scrolling.
 *
 * It asks for exactly the block set Home's board widgets ask for, which means
 * it shares that cache entry rather than opening a second poll of the same
 * symbols — the tape is free on Home and one request everywhere else. It also
 * owns the polling: it is mounted on every screen, so the boards inherit a
 * 60-second refresh without asking for one.
 */
export function TickerTape() {
  const { navigate } = useTerminal();
  const board = useSharedBoard({ refetchInterval: 60_000 });

  // Indices first: the world, then your names. Rows without a price are
  // dropped — a mistyped ticker scrolling past as "— —" is just noise.
  const items = (board.data?.blocks ?? [])
    .flatMap((b) => b.rows)
    .filter((r) => r.last !== null);

  return (
    <div className="shrink-0 flex items-stretch border-t border-terminal-border bg-terminal-panel text-xs">
      <Tape items={items} onPick={(s) => navigate("research", s)} />
      <div className="shrink-0 flex items-center gap-2 px-2 border-l border-terminal-border">
        {/* Not "LIVE". The feed is delayed and the strip should say so, because
            this sits above screens people act on. */}
        <span
          className="hidden sm:inline border border-terminal-amber text-terminal-amber px-1 py-px text-[10px] tracking-wider"
          title="yfinance quotes are end-of-day or 15 minutes behind"
        >
          15-MIN DELAYED
        </span>
        <span className="text-terminal-dim num whitespace-nowrap">
          {board.data ? asOf(board.data.as_of) : "—"}
        </span>
        <button
          onClick={() => board.refetch()}
          className={`hover:text-terminal-amber ${
            board.isFetching ? "text-terminal-amber animate-pulse" : "text-terminal-dim"
          }`}
          title="Refresh quotes"
        >
          ↻
        </button>
      </div>
    </div>
  );
}

function Tape({
  items,
  onPick,
}: {
  items: MarketRow[];
  onPick: (symbol: string) => void;
}) {
  if (items.length === 0) {
    return (
      <div className="flex-1 min-w-0 px-3 py-1 text-terminal-dim">
        Waiting for quotes…
      </div>
    );
  }

  const duration = `${Math.round(items.length * SECONDS_PER_ITEM)}s`;

  return (
    // `group` so hovering anywhere on the strip halts it: the entries are a
    // moving target otherwise, and clicking one navigates. The mask fades the
    // last stretch so entries dissolve into the status cluster instead of
    // being guillotined mid-number at its border.
    <div
      className="group flex-1 min-w-0 overflow-hidden motion-reduce:overflow-x-auto
                 [mask-image:linear-gradient(to_right,transparent,black_1.5rem,black_calc(100%-2.5rem),transparent)]"
    >
      <div
        className="flex w-max animate-marquee group-hover:[animation-play-state:paused] motion-reduce:animate-none"
        style={{ animationDuration: duration }}
      >
        {/* Two identical copies: the animation travels exactly one copy's width,
            so the second is where the first began and the seam never shows. */}
        <Run items={items} onPick={onPick} />
        <Run items={items} onPick={onPick} ariaHidden />
      </div>
    </div>
  );
}

function Run({
  items,
  onPick,
  ariaHidden = false,
}: {
  items: MarketRow[];
  onPick: (symbol: string) => void;
  ariaHidden?: boolean;
}) {
  return (
    <div className="flex" aria-hidden={ariaHidden || undefined}>
      {items.map((row) => (
        <button
          key={row.id}
          onClick={() => onPick(row.symbol)}
          tabIndex={ariaHidden ? -1 : undefined}
          title={`${row.symbol} — open in Research`}
          // Spacing lives in the padding rather than a flex gap: a gap would
          // add one extra space between the two copies and break the loop.
          className="flex items-center gap-1.5 px-3 py-1 whitespace-nowrap hover:bg-terminal-panelAlt"
        >
          <span className="text-terminal-text">{row.label}</span>
          <span className="num text-terminal-dim">{fmtPrice(row.last)}</span>
          <span className={`num ${colorClass(row.change_pct)}`}>
            {fmtPctSigned(row.change_pct)}
          </span>
        </button>
      ))}
    </div>
  );
}

function asOf(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleTimeString();
}
