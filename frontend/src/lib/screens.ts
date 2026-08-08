import { lazy, type ComponentType, type LazyExoticComponent } from "react";

/**
 * The one place a screen is declared.
 *
 * A screen owns the whole work area — the nav bar swaps between them the way a
 * browser swaps tabs, and only one is mounted at a time. Panels that belong
 * together (chart, fundamentals, quote, watchlist, symbol news) are composed
 * into a single Research screen rather than being screens of their own.
 *
 * The nav bar, the Alt-N keyboard handler and the command bar all read from
 * this array, so adding a screen means adding one entry rather than editing
 * three call sites. Components are lazy so each screen is its own chunk —
 * Dependencies alone pulls in the whole SVG graph renderer, and recharts is
 * only paid for by the screens that plot.
 */
export interface Screen {
  id: string;
  title: string;
  /**
   * Key for the Alt binding, as printed on the keycap ("1", "H"). Absent means
   * no keyboard shortcut. Matching happens on KeyboardEvent.code, so this is a
   * physical key rather than the character Alt actually produces.
   */
  shortcut?: string;
  /** Extra names the command bar will accept for this screen. */
  aliases: string[];
  component: LazyExoticComponent<ComponentType>;
  /**
   * Whether the screen renders the active symbol. Picking a ticker in the
   * command bar retargets a symbol-scoped screen in place; from anywhere else
   * it opens Research on that ticker.
   */
  symbolScoped: boolean;
}

export const SCREENS: Screen[] = [
  {
    id: "home",
    title: "Home",
    shortcut: "H",
    aliases: ["dashboard", "rundown", "world", "start"],
    component: lazy(() => import("../screens/Home")),
    symbolScoped: false,
  },
  {
    id: "markets",
    title: "Markets",
    shortcut: "M",
    aliases: ["board", "boards", "global", "indices"],
    component: lazy(() => import("../screens/Markets")),
    symbolScoped: false,
  },
  {
    id: "research",
    title: "Research",
    shortcut: "1",
    // Carries the names of the panels it contains: "fa" and "chart" were
    // destinations of their own for a while, and typing them should still land
    // somewhere sensible rather than nowhere.
    aliases: [
      "res",
      "overview",
      "chart",
      "price",
      "candles",
      "quote",
      "q",
      "fa",
      "fundamentals",
      "financials",
      "ratios",
      "statements",
      "watchlist",
      "wl",
      "symbol-news",
    ],
    component: lazy(() => import("../screens/Research")),
    symbolScoped: true,
  },
  {
    id: "portfolio",
    title: "Portfolio",
    shortcut: "2",
    aliases: ["pf", "positions", "holdings"],
    component: lazy(() => import("../screens/Portfolio")),
    symbolScoped: false,
  },
  {
    id: "screener",
    title: "Screener",
    shortcut: "3",
    aliases: ["scr", "screen", "filter"],
    component: lazy(() => import("../screens/Screener")),
    symbolScoped: false,
  },
  {
    id: "news",
    title: "News",
    shortcut: "4",
    aliases: ["headlines", "market-news", "feed"],
    component: lazy(() => import("../screens/News")),
    symbolScoped: false,
  },
  {
    id: "alerts",
    title: "Alerts",
    shortcut: "5",
    aliases: ["alert", "notify", "notifications"],
    component: lazy(() => import("../screens/Alerts")),
    symbolScoped: false,
  },
  {
    id: "earnings",
    title: "Earnings",
    shortcut: "6",
    aliases: ["cal", "calendar"],
    component: lazy(() => import("../screens/Earnings")),
    symbolScoped: false,
  },
  {
    id: "dependencies",
    title: "Dependencies",
    shortcut: "7",
    aliases: ["deps", "supply", "chain", "graph"],
    component: lazy(() => import("../screens/Dependencies")),
    symbolScoped: true,
  },
  {
    id: "paper",
    title: "Paper Trading",
    shortcut: "8",
    aliases: ["trade", "trading", "oms", "orders", "broker"],
    component: lazy(() => import("../screens/PaperTrading")),
    symbolScoped: true,
  },
];

export const DEFAULT_SCREEN = "home";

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

/**
 * The KeyboardEvent.code a shortcut binds to.
 *
 * `event.key` is the character produced, and on macOS Alt is a compose key —
 * Alt+1 arrives as '¡' and Alt+H as '˙', so matching on the character means
 * the bindings never fire there. `code` is the physical key and is stable
 * across platforms and layouts.
 */
function shortcutCode(screen: Screen): string | undefined {
  if (!screen.shortcut) return undefined;
  return /^\d$/.test(screen.shortcut)
    ? `Digit${screen.shortcut}`
    : `Key${screen.shortcut.toUpperCase()}`;
}

export function screenForShortcut(code: string): Screen | undefined {
  return SCREENS.find((s) => shortcutCode(s) === code);
}
