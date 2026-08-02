import { lazy, type ComponentType, type LazyExoticComponent } from "react";

/**
 * The one place a screen is declared.
 *
 * The nav bar, the Alt-N keyboard handler, the command bar and the dock's
 * component table all read from this array, so adding a screen means adding
 * one entry rather than editing five call sites. Components are lazy so each
 * screen is its own chunk — Dependencies alone pulls in the whole SVG graph
 * renderer, and recharts is only paid for by the screens that plot.
 */
export interface Screen {
  id: string;
  title: string;
  /** Digit for the Alt-N binding. Absent means no keyboard shortcut. */
  shortcut?: string;
  /** Extra names the command bar will accept for this screen. */
  aliases: string[];
  component: LazyExoticComponent<ComponentType>;
  /** Whether the screen gets a nav-bar button. */
  inNav: boolean;
  /** Renders the active symbol, so its dock tab is labelled with it. */
  symbolScoped: boolean;
}

export const SCREENS: Screen[] = [
  {
    id: "chart",
    title: "Chart",
    shortcut: "1",
    aliases: ["price", "candles", "graph"],
    component: lazy(() => import("../screens/Chart")),
    inNav: true,
    symbolScoped: true,
  },
  {
    id: "portfolio",
    title: "Portfolio",
    shortcut: "2",
    aliases: ["pf", "positions", "holdings"],
    component: lazy(() => import("../screens/Portfolio")),
    inNav: true,
    symbolScoped: false,
  },
  {
    id: "screener",
    title: "Screener",
    shortcut: "3",
    aliases: ["scr", "screen", "filter"],
    component: lazy(() => import("../screens/Screener")),
    inNav: true,
    symbolScoped: false,
  },
  {
    id: "news",
    title: "News",
    shortcut: "4",
    aliases: ["headlines", "market-news"],
    component: lazy(() => import("../screens/News")),
    inNav: true,
    symbolScoped: false,
  },
  {
    id: "alerts",
    title: "Alerts",
    shortcut: "5",
    aliases: ["alert", "notify", "notifications"],
    component: lazy(() => import("../screens/Alerts")),
    inNav: true,
    symbolScoped: false,
  },
  {
    id: "earnings",
    title: "Earnings",
    shortcut: "6",
    aliases: ["cal", "calendar"],
    component: lazy(() => import("../screens/Earnings")),
    inNav: true,
    symbolScoped: false,
  },
  {
    id: "dependencies",
    title: "Dependencies",
    shortcut: "7",
    aliases: ["deps", "supply", "chain"],
    component: lazy(() => import("../screens/Dependencies")),
    inNav: true,
    symbolScoped: true,
  },
  {
    id: "fundamentals",
    title: "Fundamentals",
    shortcut: "8",
    aliases: ["fa", "ratios", "financials", "statements"],
    component: lazy(() => import("../screens/Fundamentals")),
    inNav: true,
    symbolScoped: true,
  },
  {
    id: "watchlist",
    title: "Watchlist",
    shortcut: "9",
    aliases: ["wl", "list"],
    component: lazy(() => import("../screens/Watchlist")),
    inNav: true,
    symbolScoped: false,
  },
  {
    id: "quote",
    title: "Quote",
    shortcut: "0",
    aliases: ["q", "snapshot"],
    component: lazy(() => import("../screens/Quote")),
    inNav: true,
    symbolScoped: true,
  },
  {
    // Reachable from the command bar and restored by "reset layout"; kept out
    // of the nav bar because the market-wide News button sits next to it and
    // two buttons both called News would be a coin toss.
    id: "ticker-news",
    title: "Symbol News",
    aliases: ["symbol-news", "tnews"],
    component: lazy(() => import("../screens/TickerNews")),
    inNav: false,
    symbolScoped: true,
  },
];

export const NAV_SCREENS = SCREENS.filter((s) => s.inNav);

const BY_ID = new Map(SCREENS.map((s) => [s.id, s]));

export function getScreen(id: string): Screen | undefined {
  return BY_ID.get(id);
}

/** Resolve a screen from its id or any of its aliases, case-insensitively. */
export function resolveScreen(input: string): Screen | undefined {
  const q = input.trim().toLowerCase();
  if (!q) return undefined;
  return SCREENS.find((s) => s.id === q || s.aliases.includes(q));
}

export function screenForShortcut(key: string): Screen | undefined {
  return SCREENS.find((s) => s.shortcut === key);
}

/** Tab label for a dock panel: symbol-scoped screens carry the symbol. */
export function screenTitle(screen: Screen, symbol: string): string {
  return screen.symbolScoped ? `${screen.title} · ${symbol}` : screen.title;
}
