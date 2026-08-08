import { useCallback, useEffect, useRef, useState } from "react";
import GridLayout, { type Layout } from "react-grid-layout";
import { useElementSize } from "../hooks/useElementSize";
import { useMediaQuery } from "../hooks/useMediaQuery";
import { readLayout, writeLayout } from "../lib/dashboard";
import {
  COLUMNS,
  DEFAULT_LAYOUT,
  GRID_GAP,
  ROW_HEIGHT,
  WIDGETS,
  getWidget,
  tileHeight,
  type Tile,
  type WidgetContext,
} from "../lib/widgets";

interface Props {
  activeSymbol: string;
  onSelect: (symbol: string) => void;
}

/**
 * Narrower than this and the canvas becomes a stack.
 *
 * Twelve columns of a 900px window are 70px each, which is narrower than the
 * tickers in them; dragging a panel into a slot that small is a way to lose it,
 * not to arrange it. The saved arrangement is left untouched while stacked, so
 * a laptop on a train does not overwrite what the desk monitor set up.
 */
const ARRANGE_ABOVE = 1024;

/**
 * The landing screen: what the world did today, arranged how you like it.
 *
 * A canvas rather than a fixed stack — which widgets are on it, where and how
 * big are yours to set, and are remembered in this browser. Panels are the same
 * ones the rest of the terminal uses; each is `h-full` and scrolls internally,
 * so a widget is simply a panel handed a box.
 *
 * Every panel already has a title bar, so that is the drag handle rather than
 * adding a second one above it. The controls inside those bars (refresh, add,
 * region tabs) are excluded, or the first click on any of them would start a
 * drag instead.
 */
export function Home({ activeSymbol, onSelect }: Props) {
  const [tiles, setTiles] = useState<Tile[]>(readLayout);
  const canArrange = useMediaQuery(`(min-width: ${ARRANGE_ABOVE}px)`);
  // Measured here rather than with react-grid-layout's WidthProvider, which
  // takes a width of 0 from its ResizeObserver without question. Its
  // measureBeforeMount path attaches that observer to a placeholder div and
  // then swaps the node out, so it ends up watching a detached element,
  // reports 0, and the grid lays every tile out on top of the first column.
  const [canvasRef, { width }] = useElementSize<HTMLDivElement>();

  useEffect(() => {
    writeLayout(tiles);
  }, [tiles]);

  const apply = useCallback((next: Layout[]) => {
    setTiles((prev) => {
      const tidied = next.map(({ i, x, y, w, h }) => ({ i, x, y, w, h }));
      // react-grid-layout reports a layout on mount and after every gesture,
      // including ones that changed nothing. Returning the previous array in
      // that case keeps the save effect from firing on arrival.
      return same(prev, tidied) ? prev : tidied;
    });
  }, []);

  const toggle = useCallback((id: string) => {
    const def = getWidget(id);
    if (!def) return;
    setTiles((prev) => {
      if (prev.some((t) => t.i === id)) return prev.filter((t) => t.i !== id);
      // Below everything already placed, so adding a widget does not shove the
      // top of the canvas around. react-grid-layout would take Infinity for
      // this, but that is not a number JSON can hold and the save runs before
      // the grid has resolved it.
      const bottom = prev.reduce((low, t) => Math.max(low, t.y + t.h), 0);
      return [...prev, { i: id, x: 0, y: bottom, w: def.w, h: def.h }];
    });
  }, []);

  const ctx: WidgetContext = { activeSymbol, onSelect };
  const placed = tiles.filter((t) => getWidget(t.i));

  return (
    <div className="h-full min-w-0 overflow-y-auto flex flex-col">
      <Toolbar
        count={placed.length}
        canArrange={canArrange}
        placed={new Set(placed.map((t) => t.i))}
        onToggle={toggle}
        onReset={() => setTiles(DEFAULT_LAYOUT)}
      />

      {placed.length === 0 && (
        <p className="px-2 py-6 text-xs text-terminal-dim">
          Nothing on the canvas. Add a widget to get started.
        </p>
      )}

      {canArrange ? (
        <div ref={canvasRef} className="min-w-0">
          {/* Nothing until the box has been measured: a grid laid out at a
              guessed width and corrected a frame later is a visible jump. */}
          {width > 0 && (
            <GridLayout
              className="home-canvas"
              width={width}
              layout={placed.map(withBounds)}
              cols={COLUMNS}
              rowHeight={ROW_HEIGHT}
              margin={[GRID_GAP, GRID_GAP]}
              containerPadding={[GRID_GAP, 0]}
              draggableHandle=".panel-header"
              // Everything clickable in a title bar. Without this the refresh
              // and add buttons are drag surfaces and never fire.
              draggableCancel="button,select,input,textarea,a,label"
              resizeHandles={["se"]}
              onLayoutChange={apply}
            >
              {placed.map((tile) => (
                <div key={tile.i} className="min-w-0">
                  {getWidget(tile.i)!.render(ctx)}
                </div>
              ))}
            </GridLayout>
          )}
        </div>
      ) : (
        <div className="p-1 space-y-1">
          {[...placed]
            .sort((a, b) => a.y - b.y || a.x - b.x)
            .map((tile) => (
              <div key={tile.i} style={{ height: tileHeight(tile.h) }}>
                {getWidget(tile.i)!.render(ctx)}
              </div>
            ))}
        </div>
      )}
    </div>
  );
}

/** The stored tile plus the limits below which its panel stops being readable. */
function withBounds(tile: Tile): Layout {
  const def = getWidget(tile.i)!;
  return { ...tile, minW: def.minW, minH: def.minH };
}

function same(a: Tile[], b: Tile[]): boolean {
  return (
    a.length === b.length &&
    a.every((t, n) => {
      const o = b[n];
      return t.i === o.i && t.x === o.x && t.y === o.y && t.w === o.w && t.h === o.h;
    })
  );
}

function Toolbar({
  count,
  canArrange,
  placed,
  onToggle,
  onReset,
}: {
  count: number;
  canArrange: boolean;
  placed: Set<string>;
  onToggle: (id: string) => void;
  onReset: () => void;
}) {
  return (
    <div className="shrink-0 flex items-center justify-between gap-2 px-2 py-1 text-xs">
      <span className="text-terminal-dim truncate">
        {count} of {WIDGETS.length} widgets
        {canArrange
          ? " · drag a title bar to move, the bottom-right corner to resize"
          : " · widen the window past 1024px to rearrange"}
      </span>
      <div className="flex items-center gap-1 shrink-0">
        <WidgetMenu placed={placed} onToggle={onToggle} />
        <button onClick={onReset} className="btn" title="Back to the default arrangement">
          Reset
        </button>
      </div>
    </div>
  );
}

/**
 * Add and remove in one list.
 *
 * A checklist rather than an add menu plus a close button on each widget: the
 * panels' title bars are already full of their own controls, and a list of
 * everything Home can show is the only place that answers "what else is there".
 */
function WidgetMenu({
  placed,
  onToggle,
}: {
  placed: Set<string>;
  onToggle: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("pointerdown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        className={`btn ${open ? "border-terminal-amber text-terminal-amber" : ""}`}
      >
        Widgets ▾
      </button>
      {open && (
        <div className="absolute right-0 top-full mt-1 z-30 w-72 panel shadow-lg">
          {WIDGETS.map((w) => {
            const on = placed.has(w.id);
            return (
              <button
                key={w.id}
                onClick={() => onToggle(w.id)}
                className="w-full text-left px-2 py-1.5 flex gap-2 border-b border-terminal-border last:border-b-0 hover:bg-terminal-panelAlt"
              >
                <span
                  className={`shrink-0 w-3 ${
                    on ? "text-terminal-amber" : "text-terminal-border"
                  }`}
                  aria-hidden
                >
                  {on ? "✓" : "+"}
                </span>
                <span className="min-w-0">
                  <span
                    className={`block truncate ${
                      on ? "text-terminal-text" : "text-terminal-dim"
                    }`}
                  >
                    {w.title}
                    {w.symbolScoped && (
                      <span className="text-terminal-dim"> · active ticker</span>
                    )}
                  </span>
                  <span className="block text-[10px] text-terminal-dim normal-case">
                    {w.hint}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
