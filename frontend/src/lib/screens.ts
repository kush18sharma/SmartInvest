import { lazy, type ComponentType, type LazyExoticComponent } from "react";

/**
 * The one place a screen is declared.
 *
 * The nav bar, the Alt-N keyboard handler and the command bar all read from
 * this array, so adding a screen means adding one entry rather than editing
 * five call sites. Components are lazy so each screen is its own chunk —
 * Dependencies alone pulls in the whole SVG graph renderer.
 */
export interface Screen {
  id: string;
  title: string;
  /** Digit for the Alt-N binding. Absent means no keyboard shortcut. */
  shortcut?: string;
  /** Extra names the command bar will accept for this screen. */
  aliases: string[];
  component: LazyExoticComponent<ComponentType>;
  /**
   * Whether the screen appears in the nav bar. Panels that only exist as
   * composites of the Research screen are registered so they can be docked
   * and addressed by id, but do not get their own nav button.
   */
  inNav: boolean;
}

export const SCREENS: Screen[] = [
  {
    id: "research",
    title: "Research",
    shortcut: "1",
    aliases: ["res", "overview", "home"],
    component: lazy(() => import("../screens/Research")),
    inNav: true,
  },
  {
    id: "portfolio",
    title: "Portfolio",
    shortcut: "2",
    aliases: ["pf", "positions", "holdings"],
    component: lazy(() => import("../screens/Portfolio")),
    inNav: true,
  },
  {
    id: "screener",
    title: "Screener",
    shortcut: "3",
    aliases: ["scr", "screen", "filter"],
    component: lazy(() => import("../screens/Screener")),
    inNav: true,
  },
  {
    id: "news",
    title: "News",
    shortcut: "4",
    aliases: ["headlines", "feed"],
    component: lazy(() => import("../screens/News")),
    inNav: true,
  },
  {
    id: "alerts",
    title: "Alerts",
    shortcut: "5",
    aliases: ["alert", "notify", "notifications"],
    component: lazy(() => import("../screens/Alerts")),
    inNav: true,
  },
  {
    id: "earnings",
    title: "Earnings",
    shortcut: "6",
    aliases: ["cal", "calendar"],
    component: lazy(() => import("../screens/Earnings")),
    inNav: true,
  },
  {
    id: "dependencies",
    title: "Dependencies",
    shortcut: "7",
    aliases: ["deps", "supply", "graph", "chain"],
    component: lazy(() => import("../screens/Dependencies")),
    inNav: true,
  },

  // Research's constituent panels. Addressable by id so they can be docked
  // individually, but not promoted to the nav bar.
  {
    id: "watchlist",
    title: "Watchlist",
    aliases: ["wl", "list"],
    component: lazy(() => import("../screens/Watchlist")),
    inNav: false,
  },
  {
    id: "chart",
    title: "Chart",
    aliases: ["price", "candles"],
    component: lazy(() => import("../screens/Chart")),
    inNav: false,
  },
  {
    id: "quote",
    title: "Quote",
    aliases: ["q", "snapshot"],
    component: lazy(() => import("../screens/Quote")),
    inNav: false,
  },
  {
    id: "fundamentals",
    title: "Fundamentals",
    aliases: ["fa", "ratios", "financials"],
    component: lazy(() => import("../screens/Fundamentals")),
    inNav: false,
  },
  {
    id: "ticker-news",
    title: "Ticker News",
    aliases: ["symbol-news"],
    component: lazy(() => import("../screens/TickerNews")),
    inNav: false,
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
