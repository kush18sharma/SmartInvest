import { Suspense, lazy, type ReactNode } from "react";
import { BoardBlock } from "../panels/BoardBlock";
import { Earnings } from "../panels/Earnings";
import { MarketNews } from "../panels/MarketNews";
import { Movers } from "../panels/Movers";

// Off the default canvas, and the two heaviest things Home can show —
// lightweight-charts is the largest dependency in the bundle. Lazy so the cost
// lands on the people who place them rather than on every visit to Home.
const Chart = lazy(() => import("../panels/Chart").then((m) => ({ default: m.Chart })));
const QuotePanel = lazy(() =>
  import("../panels/QuotePanel").then((m) => ({ default: m.QuotePanel }))
);
const SymbolNews = lazy(() =>
  import("../panels/News").then((m) => ({ default: m.News }))
);

export interface WidgetContext {
  activeSymbol: string;
  onSelect: (symbol: string) => void;
}

/**
 * The one place a Home widget is declared.
 *
 * Home is a canvas: which widgets are on it, where, and how big are the user's
 * to decide and are remembered per browser. This array is the catalogue behind
 * the Widgets menu, and it supplies the size a widget starts at and the size
 * below which it stops being readable.
 *
 * Sizes are grid units — `COLUMNS` across the canvas, `ROW_HEIGHT` px per row.
 */
export interface WidgetDef {
  id: string;
  title: string;
  /** One line in the Widgets menu: what it is for, not what it is called. */
  hint: string;
  w: number;
  h: number;
  minW: number;
  minH: number;
  /** Follows the active ticker, so the menu can say so. */
  symbolScoped?: boolean;
  render: (ctx: WidgetContext) => ReactNode;
}

export const COLUMNS = 12;
export const ROW_HEIGHT = 28;
export const GRID_GAP = 4;

export const WIDGETS: WidgetDef[] = [
  {
    id: "indices",
    title: "Global Indices",
    hint: "What the world's benchmarks did today",
    w: 7,
    h: 12,
    minW: 3,
    minH: 5,
    render: ({ activeSymbol, onSelect }) => (
      <BoardBlock
        block="indices"
        title="Global Indices"
        activeSymbol={activeSymbol}
        onSelect={onSelect}
      />
    ),
  },
  {
    id: "watchlist",
    title: "Watchlist",
    hint: "Your own list, quoted — the same one Research edits",
    w: 5,
    h: 12,
    minW: 3,
    minH: 5,
    render: ({ activeSymbol, onSelect }) => (
      <BoardBlock
        block="watchlist"
        title="Watchlist"
        activeSymbol={activeSymbol}
        onSelect={onSelect}
        addHint="AAPL, MSFT, RELIANCE.NS — comma separated"
        emptyHint="Nothing here yet. Add symbols with + to track them."
      />
    ),
  },
  {
    id: "movers",
    title: "Movers",
    hint: "The day's extremes for the indices you follow",
    w: 7,
    h: 11,
    minW: 3,
    minH: 5,
    render: ({ activeSymbol, onSelect }) => (
      <Movers activeSymbol={activeSymbol} onSelect={onSelect} />
    ),
  },
  {
    id: "earnings",
    title: "Earnings Calendar",
    hint: "When each name on its own list next reports",
    w: 5,
    h: 11,
    minW: 3,
    minH: 5,
    render: ({ activeSymbol, onSelect }) => (
      <Earnings compact defaultDays={90} activeSymbol={activeSymbol} onSelect={onSelect} />
    ),
  },
  {
    id: "news",
    title: "Market News",
    hint: "Headlines by region",
    w: 12,
    h: 12,
    minW: 3,
    minH: 5,
    render: () => <MarketNews />,
  },
  {
    id: "chart",
    title: "Chart",
    hint: "Candles and volume for the active ticker",
    w: 8,
    h: 14,
    minW: 4,
    minH: 8,
    symbolScoped: true,
    render: ({ activeSymbol }) => (
      <Lazy>
        <Chart symbol={activeSymbol} />
      </Lazy>
    ),
  },
  {
    id: "quote",
    title: "Quote",
    hint: "Price, range and key figures for the active ticker",
    w: 4,
    h: 12,
    minW: 3,
    minH: 6,
    symbolScoped: true,
    render: ({ activeSymbol, onSelect }) => (
      <Lazy>
        <QuotePanel symbol={activeSymbol} onSelect={onSelect} />
      </Lazy>
    ),
  },
  {
    id: "symbol-news",
    title: "Ticker News",
    hint: "Coverage of the active ticker alone",
    w: 4,
    h: 12,
    minW: 3,
    minH: 5,
    symbolScoped: true,
    render: ({ activeSymbol }) => (
      <Lazy>
        <SymbolNews symbol={activeSymbol} />
      </Lazy>
    ),
  },
];

const BY_ID = new Map(WIDGETS.map((w) => [w.id, w]));

export function getWidget(id: string): WidgetDef | undefined {
  return BY_ID.get(id);
}

/** A tile on the canvas: a widget id and the box it occupies. */
export interface Tile {
  i: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * What Home looks like before anyone moves anything: the five original
 * sections, but two abreast instead of stacked, because the reason to have a
 * canvas at all is that a 27-inch monitor should not show one panel at a time.
 */
export const DEFAULT_LAYOUT: Tile[] = [
  { i: "indices", x: 0, y: 0, w: 7, h: 12 },
  { i: "watchlist", x: 7, y: 0, w: 5, h: 12 },
  { i: "movers", x: 0, y: 12, w: 7, h: 11 },
  { i: "earnings", x: 7, y: 12, w: 5, h: 11 },
  { i: "news", x: 0, y: 23, w: 12, h: 12 },
];

/** Height in pixels of a tile `h` rows tall, for the stacked narrow layout. */
export function tileHeight(h: number): number {
  return h * ROW_HEIGHT + (h - 1) * GRID_GAP;
}

function Lazy({ children }: { children: ReactNode }) {
  return (
    <Suspense
      fallback={
        <div className="panel h-full flex items-center justify-center text-xs text-terminal-dim">
          Loading…
        </div>
      }
    >
      {children}
    </Suspense>
  );
}
