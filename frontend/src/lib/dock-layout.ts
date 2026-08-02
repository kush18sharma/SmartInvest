import type { DockviewApi, SerializedDockview } from "dockview";
import { SCREENS, getScreen, screenTitle } from "./screens";

const REGISTERED_IDS = new Set(SCREENS.map((s) => s.id));

/**
 * The arrangement a first-run user sees, and what "reset layout" restores.
 * Reproduces the fixed grid this replaced: watchlist rail, chart over
 * fundamentals, quote over symbol news.
 */
export function applyDefaultLayout(api: DockviewApi, symbol: string): void {
  api.clear();
  const title = (id: string) => {
    const screen = getScreen(id);
    return screen ? screenTitle(screen, symbol) : id;
  };

  api.addPanel({ id: "chart", component: "chart", title: title("chart") });
  api.addPanel({
    id: "watchlist",
    component: "watchlist",
    title: title("watchlist"),
    position: { direction: "left", referencePanel: "chart" },
    initialWidth: 220,
  });
  api.addPanel({
    id: "fundamentals",
    component: "fundamentals",
    title: title("fundamentals"),
    position: { direction: "below", referencePanel: "chart" },
  });
  api.addPanel({
    id: "quote",
    component: "quote",
    title: title("quote"),
    position: { direction: "right", referencePanel: "chart" },
    initialWidth: 340,
  });
  api.addPanel({
    id: "ticker-news",
    component: "ticker-news",
    title: title("ticker-news"),
    position: { direction: "below", referencePanel: "quote" },
  });

  api.getPanel("chart")?.api.setActive();
}

/**
 * Relabel every symbol-scoped panel. Needed both when the symbol changes and
 * after a restore, since the saved layout carries the titles from whichever
 * symbol was active when it was written.
 */
export function retitlePanels(api: DockviewApi, symbol: string): void {
  for (const panel of api.panels) {
    const screen = getScreen(panel.id);
    if (screen?.symbolScoped) panel.api.setTitle(screenTitle(screen, symbol));
  }
}

/**
 * dockview leaves its api in a half-built state if `fromJSON` meets a
 * component id it does not know, and that happens for real whenever a panel is
 * renamed or dropped between releases. Screen the payload before handing it
 * over so a stale layout degrades to the default instead of a broken dock.
 */
export function isRestorableLayout(layout: unknown): layout is SerializedDockview {
  if (!layout || typeof layout !== "object") return false;
  const panels = (layout as { panels?: unknown }).panels;
  if (!panels || typeof panels !== "object") return false;

  const entries = Object.values(panels as Record<string, unknown>);
  if (entries.length === 0) return false;

  return entries.every((panel) => {
    const component = (panel as { contentComponent?: unknown })?.contentComponent;
    return typeof component === "string" && REGISTERED_IDS.has(component);
  });
}
