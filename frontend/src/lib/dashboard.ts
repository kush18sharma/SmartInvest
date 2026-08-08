import { COLUMNS, DEFAULT_LAYOUT, getWidget, type Tile } from "./widgets";

const STORAGE_KEY = "investsmart.home.canvas.v1";

/**
 * Where you left the Home canvas.
 *
 * Cosmetic state, like the session in terminal-context: a browser that refuses
 * storage (private mode, storage off) gets the default arrangement every time
 * rather than an error. The key carries a version so a future change to the
 * grid's shape can start people over instead of trying to migrate boxes.
 */
export function readLayout(): Tile[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_LAYOUT;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return DEFAULT_LAYOUT;
    const tiles = parsed.map(toTile).filter((t): t is Tile => t !== null);
    // An empty canvas is a legitimate thing to have saved — you removed every
    // widget — so only a file we could make nothing of falls back.
    return parsed.length > 0 && tiles.length === 0 ? DEFAULT_LAYOUT : tiles;
  } catch {
    return DEFAULT_LAYOUT;
  }
}

export function writeLayout(tiles: Tile[]): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(tiles));
  } catch {
    // Not worth surfacing: the canvas works, it just forgets.
  }
}

/**
 * A stored entry, or null if it cannot be trusted.
 *
 * Widgets that no longer exist are dropped rather than rendered as an empty
 * box, and the geometry is clamped: a tile saved wider than the grid, or with a
 * height of zero, would otherwise be a permanently broken tile that no amount
 * of dragging fixes.
 */
function toTile(raw: unknown): Tile | null {
  if (typeof raw !== "object" || raw === null) return null;
  const t = raw as Record<string, unknown>;
  const def = typeof t.i === "string" ? getWidget(t.i) : undefined;
  if (!def) return null;

  const w = clamp(int(t.w, def.w), def.minW, COLUMNS);
  return {
    i: def.id,
    w,
    h: Math.max(int(t.h, def.h), def.minH),
    x: clamp(int(t.x, 0), 0, COLUMNS - w),
    y: Math.max(int(t.y, 0), 0),
  };
}

function int(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.round(value)
    : fallback;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}
