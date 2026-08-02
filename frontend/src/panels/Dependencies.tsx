/**
 * Dependencies — multi-lane supply-chain comparison view.
 *
 * Each "lane" is an independent dependency graph anchored on its own focal
 * ticker, so you can compare how AAPL, AVGO, QCOM (etc.) sit in their
 * respective ecosystems side by side. Up to 10 lanes.
 *
 * Layout per lane: hierarchical left-to-right.
 *   level < 0  → upstream suppliers (left of focal)
 *   level = 0  → focal node (center, amber)
 *   level > 0  → downstream customers (right of focal)
 * Edges flow supplier → customer (direction of goods), drawn as cubic
 * Bezier curves with arrowheads on the customer end.
 *
 * Each node also carries a 1-day change chip (green/red) sourced from a
 * single batched `/api/quote/batch` call deduped at this parent — so AAPL
 * appearing in two lanes only fetches once.
 *
 * Hand-rolled SVG. <30 nodes per lane is the realistic case; a graph
 * library would dwarf the rendering code.
 */
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { api, type Bar, type Quote } from "../lib/api";
import {
  apiExt,
  type BatchQuote,
  type BatchQuoteMap,
  type GraphEdge,
  type GraphNode,
  type SupplyGraphResponse,
} from "../lib/api-ext";
import { fmtCompact, fmtNum, fmtPct, colorClass } from "../lib/format";

interface Props {
  symbol: string;
  onSelect: (sym: string) => void;
  onOpenResearch?: (sym?: string) => void;
}

const MAX_LANES = 10;

// ---- Layout constants -------------------------------------------------------
const COL_GAP = 230;
const ROW_GAP = 60;
const NODE_W = 160;
const NODE_H = 44;
const MARGIN_X = 80;
const MARGIN_Y = 56; // includes room for direction header strip

interface PositionedNode extends GraphNode {
  x: number;
  y: number;
}

interface LaneLayout {
  positioned: PositionedNode[];
  width: number;
  height: number;
  levels: number[]; // sorted ascending
  minLevel: number;
  // Pixel x for the centre of each level column (used by direction header).
  levelToX: Map<number, number>;
}

function layout(nodes: GraphNode[]): LaneLayout {
  if (nodes.length === 0) {
    return {
      positioned: [],
      width: 480,
      height: 200,
      levels: [],
      minLevel: 0,
      levelToX: new Map(),
    };
  }
  const byLevel = new Map<number, GraphNode[]>();
  for (const n of nodes) {
    const list = byLevel.get(n.level) ?? [];
    list.push(n);
    byLevel.set(n.level, list);
  }
  // Focal floats to the top of its bucket; others alphabetical for stability.
  for (const [, list] of byLevel) {
    list.sort((a, b) => {
      if (a.is_focal) return -1;
      if (b.is_focal) return 1;
      return a.id.localeCompare(b.id);
    });
  }

  const levels = Array.from(byLevel.keys()).sort((a, b) => a - b);
  const minLevel = levels[0];
  const maxLevel = levels[levels.length - 1];
  const tallest = Math.max(...levels.map((lv) => byLevel.get(lv)!.length));
  const height = MARGIN_Y * 2 + Math.max(1, tallest) * ROW_GAP;
  const width = MARGIN_X * 2 + (maxLevel - minLevel + 1) * COL_GAP;

  const levelToX = new Map<number, number>();
  const positioned: PositionedNode[] = [];
  for (const lv of levels) {
    const bucket = byLevel.get(lv)!;
    const colIdx = lv - minLevel;
    const x = MARGIN_X + colIdx * COL_GAP + NODE_W / 2;
    levelToX.set(lv, x);
    const totalH = bucket.length * ROW_GAP;
    const yStart = (height - totalH) / 2 + ROW_GAP / 2;
    bucket.forEach((n, i) => {
      positioned.push({ ...n, x, y: yStart + i * ROW_GAP });
    });
  }
  return { positioned, width, height, levels, minLevel, levelToX };
}

// Cubic Bezier control points: lift the curve horizontally between source
// and target so multiple edges fan out instead of stacking on each other.
function bezierPath(sx: number, sy: number, tx: number, ty: number): string {
  const dx = Math.max(40, (tx - sx) * 0.45);
  const c1x = sx + dx;
  const c1y = sy;
  const c2x = tx - dx;
  const c2y = ty;
  return `M ${sx} ${sy} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${tx} ${ty}`;
}

// ============================================================================
// Top-level component: lane manager + shared chrome
// ============================================================================
export function Dependencies({ symbol, onSelect, onOpenResearch }: Props) {
  // Lane order = display order. Parent's `symbol` is always pinned to lanes[0].
  const [lanes, setLanes] = useState<string[]>([symbol.toUpperCase()]);
  const [depth, setDepth] = useState<number>(2);
  const [addBuf, setAddBuf] = useState<string>("");
  const [quoteCache, setQuoteCache] = useState<BatchQuoteMap>({});
  // Symbols we've already requested a quote for (covers in-flight requests so
  // we don't refire while the first batch is still resolving).
  const requestedRef = useRef<Set<string>>(new Set());

  // Sync external symbol changes (e.g. from CommandBar) into lane 0.
  useEffect(() => {
    const up = symbol.toUpperCase();
    setLanes((prev) => {
      if (prev[0] === up) return prev;
      // Move-to-front semantics: if the new symbol is already a lane, raise
      // it to position 0; otherwise insert it at 0 and trim to MAX_LANES.
      const filtered = prev.filter((s) => s !== up);
      return [up, ...filtered].slice(0, MAX_LANES);
    });
  }, [symbol]);

  // Batch-fetch quotes for any new symbols a lane reports. Debounced via
  // microtask so multiple lanes mounting at once produce a single request.
  const ensureQuotes = useCallback(async (symbols: string[]) => {
    const need = symbols.filter(
      (s) => s && !requestedRef.current.has(s.toUpperCase())
    );
    if (need.length === 0) return;
    need.forEach((s) => requestedRef.current.add(s.toUpperCase()));
    try {
      // Backend caps each batch at 50; chunk defensively.
      for (let i = 0; i < need.length; i += 50) {
        const chunk = need.slice(i, i + 50);
        const r = await apiExt.batchQuotes(chunk);
        setQuoteCache((prev) => ({ ...prev, ...r }));
      }
    } catch {
      // Quote chips just won't render for these symbols. Not fatal.
      need.forEach((s) => requestedRef.current.delete(s.toUpperCase()));
    }
  }, []);

  function addLane(raw: string) {
    const sym = raw.trim().toUpperCase();
    if (!sym) return;
    if (lanes.includes(sym)) return;
    if (lanes.length >= MAX_LANES) return;
    setLanes((prev) => [...prev, sym]);
    setAddBuf("");
  }

  function removeLane(sym: string) {
    setLanes((prev) => {
      // Always keep at least one lane; if user removes the only one, fall
      // back to the parent's `symbol` so we never end up with zero panels.
      const next = prev.filter((s) => s !== sym);
      if (next.length === 0) return [symbol.toUpperCase()];
      return next;
    });
  }

  function moveLane(sym: string, dir: -1 | 1) {
    setLanes((prev) => {
      const i = prev.indexOf(sym);
      if (i < 0) return prev;
      const j = i + dir;
      if (j < 0 || j >= prev.length) return prev;
      const next = prev.slice();
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  }

  function onAddSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    addLane(addBuf);
  }

  return (
    <div className="h-full w-full flex flex-col p-2 gap-2">
      {/* Header strip: branding + add ticker + depth */}
      <div className="panel p-2 flex items-center gap-3 text-xs flex-wrap">
        <span className="text-terminal-amber font-bold tracking-wider whitespace-nowrap">
          DEPENDENCIES
        </span>
        <span className="text-terminal-dim hidden md:inline">
          {lanes.length} of {MAX_LANES} lanes
        </span>
        <div className="flex items-center gap-1 flex-wrap">
          {lanes.map((s, i) => (
            <span
              key={s}
              className={`inline-flex items-center gap-1 px-2 py-0.5 border rounded text-[11px] ${
                i === 0
                  ? "border-terminal-amber text-terminal-amber"
                  : "border-terminal-border text-terminal-text"
              }`}
              title={i === 0 ? "Primary symbol (driven by the search bar)" : "Compare lane"}
            >
              <span className="num">{s}</span>
              {lanes.length > 1 && (
                <>
                  <button
                    onClick={() => moveLane(s, -1)}
                    disabled={i === 0}
                    className="text-terminal-dim hover:text-terminal-text disabled:opacity-30"
                    title="Move up"
                  >
                    ↑
                  </button>
                  <button
                    onClick={() => moveLane(s, 1)}
                    disabled={i === lanes.length - 1}
                    className="text-terminal-dim hover:text-terminal-text disabled:opacity-30"
                    title="Move down"
                  >
                    ↓
                  </button>
                  <button
                    onClick={() => removeLane(s)}
                    className="text-terminal-dim hover:text-terminal-red"
                    title="Remove lane"
                  >
                    ×
                  </button>
                </>
              )}
            </span>
          ))}
          <form onSubmit={onAddSubmit} className="inline-flex items-center gap-1">
            <input
              value={addBuf}
              onChange={(e) => setAddBuf(e.target.value.toUpperCase())}
              placeholder={lanes.length >= MAX_LANES ? "max reached" : "+ ticker"}
              disabled={lanes.length >= MAX_LANES}
              className="bg-terminal-panel border border-terminal-border rounded px-2 py-0.5 text-[11px] w-24 disabled:opacity-50"
              maxLength={20}
            />
          </form>
        </div>
        <div className="flex items-center gap-1 ml-auto">
          <span className="text-terminal-dim">Depth:</span>
          {[1, 2, 3].map((d) => (
            <button
              key={d}
              onClick={() => setDepth(d)}
              className={`btn ${depth === d ? "border-terminal-amber text-terminal-amber" : ""}`}
              title={`Show ${d} hop${d === 1 ? "" : "s"} per lane`}
            >
              {d}
            </button>
          ))}
        </div>
      </div>

      {/* Legend / direction key */}
      <div className="panel p-2 text-[11px] text-terminal-dim flex items-center gap-4 flex-wrap">
        <span className="text-terminal-blue">← UPSTREAM</span>
        <span>suppliers feed into the focal node</span>
        <span className="mx-2 text-terminal-amber">●</span>
        <span>focal</span>
        <span className="mx-2 text-terminal-green">→ DOWNSTREAM</span>
        <span>focal supplies these customers</span>
        <span className="ml-auto">click a node to preview · arrows trace goods-flow direction</span>
      </div>

      {/* Stack of lanes */}
      <div className="flex-1 min-h-0 overflow-auto flex flex-col gap-2">
        {lanes.map((s) => (
          <DependencyLane
            key={s}
            symbol={s}
            depth={depth}
            quotes={quoteCache}
            onSymbolsLoaded={ensureQuotes}
            onSelect={onSelect}
            onRemove={lanes.length > 1 ? () => removeLane(s) : undefined}
            onOpenResearch={onOpenResearch}
            isPrimary={s === lanes[0]}
          />
        ))}
      </div>
    </div>
  );
}

// ============================================================================
// One lane = one independent dependency graph
// ============================================================================
interface LaneProps {
  symbol: string;
  depth: number;
  quotes: BatchQuoteMap;
  onSymbolsLoaded: (symbols: string[]) => void;
  onSelect: (sym: string) => void;
  onOpenResearch?: (sym?: string) => void;
  onRemove?: () => void;
  isPrimary: boolean;
}

function DependencyLane({
  symbol,
  depth,
  quotes,
  onSymbolsLoaded,
  onSelect,
  onOpenResearch,
  onRemove,
  isPrimary,
}: LaneProps) {
  const [data, setData] = useState<SupplyGraphResponse | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [hoverEdge, setHoverEdge] = useState<GraphEdge | null>(null);
  const [selectedNode, setSelectedNode] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setErr(null);
    setSelectedNode(null);
    apiExt.supplyChain
      .graph(symbol, depth)
      .then((r) => {
        if (cancelled) return;
        setData(r);
        // Hand the parent every node-symbol so it can batch-fetch quotes.
        onSymbolsLoaded(r.nodes.map((n) => n.id));
      })
      .catch((e) => !cancelled && setErr((e as Error).message))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [symbol, depth, onSymbolsLoaded]);

  const { positioned, width, height, levels, minLevel, levelToX, nodeById } = useMemo(() => {
    const nodes = data?.nodes ?? [];
    const lo = layout(nodes);
    const nodeById = new Map(lo.positioned.map((n) => [n.id, n]));
    return { ...lo, nodeById };
  }, [data]);

  return (
    <div className="panel flex flex-col min-h-[280px]">
      {/* Lane header */}
      <div className="panel-header flex items-center gap-2">
        <span className={`font-bold tracking-wider ${isPrimary ? "text-terminal-amber" : "text-terminal-text"}`}>
          {symbol}
        </span>
        {data && (
          <span className="text-terminal-dim text-[11px]">
            {data.nodes.length} nodes · {data.edges.length} edges
          </span>
        )}
        {loading && <span className="text-terminal-amber text-[11px]">loading…</span>}
        {err && <span className="text-terminal-red text-[11px] truncate">{err}</span>}
        <div className="ml-auto flex items-center gap-1">
          {onOpenResearch && (
            <button
              onClick={() => onOpenResearch(symbol)}
              className="btn text-[11px]"
              title="Open this ticker in Research"
            >
              research →
            </button>
          )}
          {onRemove && (
            <button
              onClick={onRemove}
              className="btn text-[11px] hover:border-terminal-red hover:text-terminal-red"
              title="Remove this lane"
            >
              × remove
            </button>
          )}
        </div>
      </div>

      {/* Lane body: graph + (optional) side info card */}
      <div className="flex flex-1 min-h-0 gap-2 p-2">
        <div className="flex-1 min-h-0 overflow-auto relative">
          {data && data.nodes.length === 0 && !loading && (
            <div className="absolute inset-0 flex items-center justify-center text-terminal-dim text-xs">
              No supply-chain links recorded for {symbol}.
              <br />
              Add some from Research → Fundamentals → supply.
            </div>
          )}
          {data && data.nodes.length > 0 && (
            <LaneSvg
              positioned={positioned}
              edges={data.edges}
              nodeById={nodeById}
              width={width}
              height={height}
              levels={levels}
              minLevel={minLevel}
              levelToX={levelToX}
              quotes={quotes}
              hoverEdge={hoverEdge}
              setHoverEdge={setHoverEdge}
              selectedNode={selectedNode}
              setSelectedNode={setSelectedNode}
              focal={symbol}
            />
          )}
        </div>

        {selectedNode && (
          <NodeInfoCard
            key={`${symbol}:${selectedNode}`}
            symbol={selectedNode}
            isFocal={selectedNode === symbol}
            quote={quotes[selectedNode] ?? null}
            onClose={() => setSelectedNode(null)}
            onRecenter={(s) => onSelect(s)}
            onOpenResearch={(s) => onOpenResearch?.(s)}
          />
        )}
      </div>
    </div>
  );
}

// ============================================================================
// Pure SVG render (kept separate so React only re-renders this on graph data
// or hover/select changes; the lane shell stays stable).
// ============================================================================
interface SvgProps {
  positioned: PositionedNode[];
  edges: GraphEdge[];
  nodeById: Map<string, PositionedNode>;
  width: number;
  height: number;
  levels: number[];
  minLevel: number;
  levelToX: Map<number, number>;
  quotes: BatchQuoteMap;
  hoverEdge: GraphEdge | null;
  setHoverEdge: (e: GraphEdge | null) => void;
  selectedNode: string | null;
  setSelectedNode: (id: string | null) => void;
  focal: string;
}

function LaneSvg({
  positioned,
  edges,
  nodeById,
  width,
  height,
  levels,
  levelToX,
  quotes,
  hoverEdge,
  setHoverEdge,
  selectedNode,
  setSelectedNode,
}: SvgProps) {
  return (
    <svg
      width={width}
      height={height}
      className="block"
      style={{ minWidth: "100%", minHeight: "100%" }}
    >
      <defs>
        {/* Soft amber arrow for normal edges */}
        <marker
          id="arrow"
          viewBox="0 0 10 10"
          refX="9"
          refY="5"
          markerWidth="7"
          markerHeight="7"
          orient="auto-start-reverse"
        >
          <path d="M 0 0 L 10 5 L 0 10 z" fill="#ffb000" opacity="0.85" />
        </marker>
        {/* Brighter blue arrow for hovered edges */}
        <marker
          id="arrow-hover"
          viewBox="0 0 10 10"
          refX="9"
          refY="5"
          markerWidth="8"
          markerHeight="8"
          orient="auto-start-reverse"
        >
          <path d="M 0 0 L 10 5 L 0 10 z" fill="#33b1ff" />
        </marker>
        {/* Subtle node gradient for depth */}
        <linearGradient id="node-fill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#141414" />
          <stop offset="100%" stopColor="#080808" />
        </linearGradient>
        <linearGradient id="node-fill-focal" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#4a3500" />
          <stop offset="100%" stopColor="#2a1d00" />
        </linearGradient>
      </defs>

      {/* Direction header strip */}
      {levels.map((lv) => {
        const x = levelToX.get(lv)!;
        let label = "";
        let color = "#888";
        if (lv === 0) {
          label = "FOCAL";
          color = "#ffb000";
        } else if (lv < 0) {
          label = `← UPSTREAM ${lv}`;
          color = "#33b1ff";
        } else {
          label = `DOWNSTREAM +${lv} →`;
          color = "#00ff88";
        }
        return (
          <g key={`hdr-${lv}`}>
            <text
              x={x}
              y={20}
              textAnchor="middle"
              fill={color}
              fontFamily="'JetBrains Mono', Menlo, monospace"
              fontSize={10}
              fontWeight={700}
              letterSpacing={1.5}
            >
              {label}
            </text>
            {/* Faint vertical guide */}
            <line
              x1={x}
              y1={28}
              x2={x}
              y2={height - 12}
              stroke="#1a1a1a"
              strokeDasharray="2 4"
              strokeWidth={1}
            />
          </g>
        );
      })}

      {/* Edges (drawn first so nodes stack on top) */}
      {edges.map((e) => {
        const s = nodeById.get(e.source);
        const t = nodeById.get(e.target);
        if (!s || !t) return null;
        const sx = s.x + NODE_W / 2;
        const sy = s.y;
        const tx = t.x - NODE_W / 2;
        const ty = t.y;
        const isHover = hoverEdge?.id === e.id;
        // Direction colour: positive level deltas (toward customer) = green tint;
        // negative (toward supplier) shouldn't happen given the canonical graph
        // shape, but we colour both consistently from the customer's perspective.
        const stroke = isHover ? "#33b1ff" : "#ffb00099";
        const path = bezierPath(sx, sy, tx, ty);
        return (
          <g
            key={e.id}
            onMouseEnter={() => setHoverEdge(e)}
            onMouseLeave={() => setHoverEdge(null)}
            style={{ cursor: "default" }}
          >
            {/* Wide invisible hit area for easier hover targeting */}
            <path d={path} stroke="transparent" strokeWidth={14} fill="none" />
            <path
              d={path}
              stroke={stroke}
              strokeWidth={isHover ? 2.4 : 1.4}
              fill="none"
              markerEnd={`url(#${isHover ? "arrow-hover" : "arrow"})`}
            />
          </g>
        );
      })}

      {/* Nodes */}
      {positioned.map((n) => {
        const isFocal = n.is_focal;
        const isSelected = selectedNode === n.id;
        const stroke = isSelected ? "#33b1ff" : isFocal ? "#ffb000" : "#444";
        const strokeWidth = isSelected ? 2.5 : isFocal ? 2 : 1;
        const fill = isFocal ? "url(#node-fill-focal)" : "url(#node-fill)";
        const labelColor = isFocal ? "#ffb000" : isSelected ? "#33b1ff" : "#e6e6e6";

        const q = quotes[n.id];
        const chipText = formatChangeChip(q);
        const chipColor = changeColor(q);

        return (
          <g
            key={n.id}
            transform={`translate(${n.x - NODE_W / 2}, ${n.y - NODE_H / 2})`}
            style={{ cursor: "pointer" }}
            onClick={() => setSelectedNode(n.id)}
          >
            <rect
              width={NODE_W}
              height={NODE_H}
              rx={6}
              ry={6}
              fill={fill}
              stroke={stroke}
              strokeWidth={strokeWidth}
            />
            {/* Ticker on the left */}
            <text
              x={10}
              y={NODE_H / 2 + 5}
              fill={labelColor}
              fontFamily="'JetBrains Mono', Menlo, monospace"
              fontSize={isFocal ? 13 : 12}
              fontWeight={isFocal || isSelected ? 700 : 600}
            >
              {n.label}
            </text>
            {/* 1D change chip on the right */}
            {chipText && (
              <text
                x={NODE_W - 10}
                y={NODE_H / 2 + 4}
                textAnchor="end"
                fill={chipColor}
                fontFamily="'JetBrains Mono', Menlo, monospace"
                fontSize={11}
                fontWeight={600}
              >
                {chipText}
              </text>
            )}
            {/* Subtle level chip in the upper-right corner (skip focal) */}
            {!isFocal && (
              <text
                x={NODE_W - 6}
                y={11}
                textAnchor="end"
                fill="#666"
                fontFamily="'JetBrains Mono', Menlo, monospace"
                fontSize={9}
              >
                {n.level > 0 ? `+${n.level}` : `${n.level}`}
              </text>
            )}
          </g>
        );
      })}

      {/* Hover edge tooltip */}
      {hoverEdge && (() => {
        const s = nodeById.get(hoverEdge.source);
        const t = nodeById.get(hoverEdge.target);
        if (!s || !t) return null;
        const mx = (s.x + t.x) / 2;
        const my = (s.y + t.y) / 2;
        const label = hoverEdge.label;
        const padding = 8;
        const w = Math.min(label.length * 6.5 + padding * 2, 380);
        return (
          <g pointerEvents="none">
            <rect
              x={mx - w / 2}
              y={my - 24}
              width={w}
              height={20}
              rx={3}
              fill="#111"
              stroke="#33b1ff"
              strokeWidth={1}
            />
            <text
              x={mx}
              y={my - 10}
              textAnchor="middle"
              fill="#e6e6e6"
              fontFamily="'JetBrains Mono', Menlo, monospace"
              fontSize={11}
            >
              {label.length > 58 ? label.slice(0, 55) + "…" : label}
            </text>
          </g>
        );
      })()}
    </svg>
  );
}

// ---- Quote chip helpers -----------------------------------------------------
function formatChangeChip(q: BatchQuote | null | undefined): string {
  if (!q || q.change_pct == null || !Number.isFinite(q.change_pct)) return "";
  const v = q.change_pct;
  const sign = v >= 0 ? "+" : "";
  return `${sign}${v.toFixed(2)}%`;
}

function changeColor(q: BatchQuote | null | undefined): string {
  if (!q || q.change_pct == null) return "#888";
  return q.change_pct >= 0 ? "#00ff88" : "#ff3b3b";
}

// ============================================================================
// Side info card (unchanged shape from the previous Network panel, just lifted
// over and given a quote-prop short-circuit so it can render instantly when the
// batch cache already has data).
// ============================================================================
function NodeInfoCard({
  symbol,
  isFocal,
  quote: cachedQuote,
  onClose,
  onRecenter,
  onOpenResearch,
}: {
  symbol: string;
  isFocal: boolean;
  quote: BatchQuote | null;
  onClose: () => void;
  onRecenter: (sym: string) => void;
  onOpenResearch: (sym: string) => void;
}) {
  const [quote, setQuote] = useState<Quote | null>(null);
  const [bars, setBars] = useState<Bar[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setErr(null);
    setQuote(null);
    setBars(null);
    Promise.allSettled([api.quote(symbol), api.history(symbol, "1mo", "1d")])
      .then(([q, h]) => {
        if (cancelled) return;
        if (q.status === "fulfilled") {
          setQuote(q.value);
        } else {
          setErr((q.reason as Error)?.message || "Quote unavailable");
        }
        if (h.status === "fulfilled") {
          setBars(h.value.bars);
        }
      })
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [symbol]);

  // While the full quote is loading, render the cached batch quote so the
  // user sees price + change_pct instantly.
  // `currency` is widened to allow null: the batch endpoint omits it for
  // tickers yfinance couldn't resolve, whereas a full Quote always has one.
  const display:
    | (Pick<Quote, "last" | "change" | "change_pct" | "name" | "sector" | "industry" | "market_cap" | "pe"> & {
        currency: string | null;
      })
    | null =
    quote ??
    (cachedQuote
      ? {
          last: cachedQuote.last,
          change: cachedQuote.change,
          change_pct: cachedQuote.change_pct,
          currency: cachedQuote.currency,
          name: null,
          sector: null,
          industry: null,
          market_cap: null,
          pe: null,
        }
      : null);

  return (
    <div className="panel w-[280px] min-h-0 flex flex-col">
      <div className="panel-header">
        <span className="text-terminal-amber font-bold tracking-wider">{symbol}</span>
        <button
          onClick={onClose}
          className="text-terminal-dim hover:text-terminal-text text-xs"
          title="Close (Esc)"
        >
          ×
        </button>
      </div>
      <div className="p-2 text-xs flex-1 overflow-auto">
        {loading && !display && <div className="text-terminal-dim">loading…</div>}
        {!loading && err && !display && (
          <div className="text-terminal-red mb-2">{err}</div>
        )}

        {display && (
          <>
            {display.name && (
              <div className="text-terminal-dim text-[11px] mb-2 truncate" title={display.name}>
                {display.name}
              </div>
            )}
            <div className="flex items-baseline gap-2 mb-2">
              <span className="text-xl font-bold num">{fmtNum(display.last, 2)}</span>
              <span className={`text-xs num ${colorClass(display.change)}`}>
                {display.change != null
                  ? (display.change >= 0 ? "+" : "") + display.change.toFixed(2)
                  : "—"}
              </span>
              <span className={`text-xs num ${colorClass(display.change_pct)}`}>
                {fmtPct(display.change_pct)}
              </span>
              <span className="text-[10px] text-terminal-dim ml-auto">
                {display.currency || ""}
              </span>
            </div>
          </>
        )}

        <MiniSparkline bars={bars} />

        {quote && (
          <div className="mt-2">
            <MiniRow label="Mkt Cap" value={fmtCompact(quote.market_cap)} />
            <MiniRow label="P/E" value={fmtNum(quote.pe)} />
            <MiniRow label="Sector" value={quote.sector || "—"} />
            <MiniRow label="Industry" value={quote.industry || "—"} />
          </div>
        )}
      </div>

      <div className="p-2 border-t border-terminal-border flex flex-col gap-1">
        {!isFocal && (
          <button
            onClick={() => onRecenter(symbol)}
            className="btn-amber w-full"
            title="Make this the focal node of the primary lane"
          >
            ↻ re-center primary lane here
          </button>
        )}
        <button
          onClick={() => onOpenResearch(symbol)}
          className="btn w-full"
          title="Open this ticker in the Research view"
        >
          → open in Research
        </button>
      </div>
    </div>
  );
}

function MiniRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between border-b border-terminal-border py-0.5">
      <span className="text-terminal-dim">{label}</span>
      <span className="num truncate ml-2 text-right" title={value}>
        {value}
      </span>
    </div>
  );
}

function MiniSparkline({ bars }: { bars: Bar[] | null }) {
  const closes = useMemo(
    () => (bars || []).filter((b) => b.close !== null).map((b) => b.close as number),
    [bars]
  );
  if (closes.length < 2) {
    return <div className="text-terminal-dim text-[11px] my-1">no trend data</div>;
  }
  const width = 256;
  const height = 60;
  const max = Math.max(...closes);
  const min = Math.min(...closes);
  const range = max - min || 1;
  const step = width / (closes.length - 1);
  const pts = closes
    .map((c, i) => `${i * step},${height - ((c - min) / range) * height}`)
    .join(" ");
  const up = closes[closes.length - 1] >= closes[0];
  const color = up ? "#00ff88" : "#ff3b3b";
  const changePct = ((closes[closes.length - 1] - closes[0]) / closes[0]) * 100;
  return (
    <div className="mt-1">
      <div className="flex justify-between text-[10px] text-terminal-dim">
        <span>30d trend</span>
        <span className={up ? "text-terminal-green" : "text-terminal-red"}>
          {changePct >= 0 ? "+" : ""}
          {changePct.toFixed(2)}%
        </span>
      </div>
      <svg width={width} height={height} className="block">
        <polyline points={pts} fill="none" stroke={color} strokeWidth="1.5" />
      </svg>
    </div>
  );
}
