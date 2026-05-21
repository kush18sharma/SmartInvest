/**
 * Network — interactive supply-chain graph viewer.
 *
 * Left-to-right hierarchical layout: nodes with negative `level` (upstream
 * suppliers) sit on the left, focal node (level 0, amber) in the middle, and
 * positive levels (downstream customers) on the right. Arrows point in the
 * direction of GOODS flow (supplier → customer), so reading left to right
 * walks the supply chain naturally.
 *
 * Click any node to re-anchor the graph on that ticker (recursively explore).
 * Hover any edge to see what product/service the relationship covers.
 *
 * Hand-rolled SVG. Avoids adding a 150KB graph library for what is a small
 * hierarchical render (<30 nodes is the realistic case here).
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { api, type Bar, type Quote } from "../lib/api";
import {
  apiExt,
  type GraphEdge,
  type GraphNode,
  type SupplyGraphResponse,
} from "../lib/api-ext";
import { fmtCompact, fmtNum, fmtPct, colorClass } from "../lib/format";

interface Props {
  symbol: string;
  onSelect: (sym: string) => void;
  // Jump to research view, optionally also switching the active symbol.
  // (When called with no argument it just switches views for the focal symbol.)
  onOpenResearch?: (sym?: string) => void;
}

interface PositionedNode extends GraphNode {
  x: number;
  y: number;
}

const COL_GAP = 220;        // horizontal distance between levels
const ROW_GAP = 56;         // vertical distance between siblings in a level
const NODE_W = 130;
const NODE_H = 36;
const MARGIN_X = 60;
const MARGIN_Y = 40;

function layout(nodes: GraphNode[]): {
  positioned: PositionedNode[];
  width: number;
  height: number;
} {
  if (nodes.length === 0) {
    return { positioned: [], width: 400, height: 200 };
  }
  // Bucket nodes by level.
  const byLevel = new Map<number, GraphNode[]>();
  for (const n of nodes) {
    const list = byLevel.get(n.level) ?? [];
    list.push(n);
    byLevel.set(n.level, list);
  }
  // Sort each bucket: focal floats to middle, others alphabetical.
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

  // Tallest column drives canvas height.
  const tallest = Math.max(...levels.map((lv) => byLevel.get(lv)!.length));
  const height = MARGIN_Y * 2 + Math.max(1, tallest) * ROW_GAP;
  const width = MARGIN_X * 2 + (maxLevel - minLevel + 1) * COL_GAP;

  const positioned: PositionedNode[] = [];
  for (const lv of levels) {
    const bucket = byLevel.get(lv)!;
    const colIdx = lv - minLevel;
    const x = MARGIN_X + colIdx * COL_GAP + NODE_W / 2;
    // Distribute vertically, centered around the midline.
    const totalH = bucket.length * ROW_GAP;
    const yStart = (height - totalH) / 2 + ROW_GAP / 2;
    bucket.forEach((n, i) => {
      positioned.push({ ...n, x, y: yStart + i * ROW_GAP });
    });
  }
  return { positioned, width, height };
}

export function Network({ symbol, onSelect, onOpenResearch }: Props) {
  const [data, setData] = useState<SupplyGraphResponse | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [depth, setDepth] = useState<number>(2);
  const [hoverEdge, setHoverEdge] = useState<GraphEdge | null>(null);
  // Click a node to preview its quote/trend without re-anchoring the graph.
  const [selectedNode, setSelectedNode] = useState<string | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setErr(null);
    // Clear node selection when the focal symbol or depth changes — the
    // selected ticker may no longer be in the new graph.
    setSelectedNode(null);
    apiExt.supplyChain
      .graph(symbol, depth)
      .then((r) => !cancelled && setData(r))
      .catch((e) => !cancelled && setErr((e as Error).message))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [symbol, depth]);

  // Esc closes the side panel.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setSelectedNode(null);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const { positioned, width, height, nodeById } = useMemo(() => {
    const nodes = data?.nodes ?? [];
    const { positioned, width, height } = layout(nodes);
    const nodeById = new Map(positioned.map((n) => [n.id, n]));
    return { positioned, width, height, nodeById };
  }, [data]);

  // ---- Render ----
  return (
    <div className="h-full w-full flex flex-col p-2 gap-2">
      <div className="panel p-2 flex items-center justify-between text-xs">
        <div className="flex items-center gap-3">
          <span className="text-terminal-amber font-bold tracking-wider">
            SUPPLY NETWORK — {symbol}
          </span>
          {data && (
            <span className="text-terminal-dim">
              {data.nodes.length} nodes · {data.edges.length} edges
            </span>
          )}
          {loading && <span className="text-terminal-amber">loading…</span>}
        </div>
        <div className="flex items-center gap-2">
          <span className="text-terminal-dim">Depth:</span>
          {[1, 2, 3].map((d) => (
            <button
              key={d}
              onClick={() => setDepth(d)}
              className={`btn ${depth === d ? "border-terminal-amber text-terminal-amber" : ""}`}
              title={`Show ${d} hop${d === 1 ? "" : "s"} from ${symbol}`}
            >
              {d}
            </button>
          ))}
          {onOpenResearch && (
            <button
              onClick={() => onOpenResearch()}
              className="btn-amber"
              title="Open research view for the active symbol"
            >
              research →
            </button>
          )}
        </div>
      </div>

      {err && (
        <div className="panel p-3 text-xs text-terminal-red">{err}</div>
      )}

      <div className="flex flex-1 min-h-0 gap-2">
        <div
          ref={wrapRef}
          className="panel flex-1 min-h-0 overflow-auto relative"
        >
        {data && data.nodes.length === 0 && (
          <div className="absolute inset-0 flex items-center justify-center text-terminal-dim text-xs">
            No supply-chain links recorded for {symbol}. Add some from
            Research → Fundamentals → supply.
          </div>
        )}
        {data && data.nodes.length > 0 && (
          <svg
            width={width}
            height={height}
            className="block"
            style={{ minWidth: "100%", minHeight: "100%" }}
          >
            {/* Arrow marker */}
            <defs>
              <marker
                id="arrow"
                viewBox="0 0 10 10"
                refX="9"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 0 0 L 10 5 L 0 10 z" fill="#ffb000" />
              </marker>
              <marker
                id="arrow-hover"
                viewBox="0 0 10 10"
                refX="9"
                refY="5"
                markerWidth="7"
                markerHeight="7"
                orient="auto-start-reverse"
              >
                <path d="M 0 0 L 10 5 L 0 10 z" fill="#33b1ff" />
              </marker>
            </defs>

            {/* Edges (drawn first so nodes sit on top) */}
            {data.edges.map((e) => {
              const s = nodeById.get(e.source);
              const t = nodeById.get(e.target);
              if (!s || !t) return null;
              // Trim endpoints so the line stops at the node border.
              const sx = s.x + NODE_W / 2;
              const sy = s.y;
              const tx = t.x - NODE_W / 2;
              const ty = t.y;
              const isHover = hoverEdge?.id === e.id;
              return (
                <g
                  key={e.id}
                  onMouseEnter={() => setHoverEdge(e)}
                  onMouseLeave={() => setHoverEdge(null)}
                  style={{ cursor: "default" }}
                >
                  {/* Wide invisible hit area for easier hover */}
                  <line
                    x1={sx}
                    y1={sy}
                    x2={tx}
                    y2={ty}
                    stroke="transparent"
                    strokeWidth={12}
                  />
                  <line
                    x1={sx}
                    y1={sy}
                    x2={tx}
                    y2={ty}
                    stroke={isHover ? "#33b1ff" : "#ffb00088"}
                    strokeWidth={isHover ? 2 : 1.2}
                    markerEnd={`url(#${isHover ? "arrow-hover" : "arrow"})`}
                  />
                </g>
              );
            })}

            {/* Nodes */}
            {positioned.map((n) => {
              const isFocal = n.is_focal;
              const isSelected = selectedNode === n.id;
              const stroke = isSelected
                ? "#33b1ff"
                : isFocal
                ? "#ffb000"
                : "#444";
              const strokeWidth = isSelected ? 2.5 : isFocal ? 2 : 1;
              const fill = isFocal ? "#3a2900" : isSelected ? "#0a1a25" : "#0a0a0a";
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
                    rx={4}
                    ry={4}
                    fill={fill}
                    stroke={stroke}
                    strokeWidth={strokeWidth}
                  />
                  <text
                    x={NODE_W / 2}
                    y={NODE_H / 2 + 4}
                    textAnchor="middle"
                    fill={isFocal ? "#ffb000" : isSelected ? "#33b1ff" : "#e6e6e6"}
                    fontFamily="'JetBrains Mono', Menlo, monospace"
                    fontSize={isFocal ? 13 : 12}
                    fontWeight={isFocal || isSelected ? 700 : 500}
                  >
                    {n.label}
                  </text>
                  {/* Level chip */}
                  {!isFocal && (
                    <text
                      x={NODE_W - 6}
                      y={11}
                      textAnchor="end"
                      fill="#888"
                      fontFamily="'JetBrains Mono', Menlo, monospace"
                      fontSize={9}
                    >
                      {n.level > 0 ? `+${n.level}` : `${n.level}`}
                    </text>
                  )}
                </g>
              );
            })}

            {/* Hover edge label */}
            {hoverEdge && (() => {
              const s = nodeById.get(hoverEdge.source);
              const t = nodeById.get(hoverEdge.target);
              if (!s || !t) return null;
              const mx = (s.x + t.x) / 2;
              const my = (s.y + t.y) / 2;
              const label = hoverEdge.label;
              const padding = 6;
              // Rough text-width estimate (monospace ~7px per char @ 11px).
              const w = Math.min(label.length * 6.5 + padding * 2, 360);
              return (
                <g pointerEvents="none">
                  <rect
                    x={mx - w / 2}
                    y={my - 22}
                    width={w}
                    height={20}
                    rx={3}
                    fill="#111"
                    stroke="#33b1ff"
                    strokeWidth={1}
                  />
                  <text
                    x={mx}
                    y={my - 8}
                    textAnchor="middle"
                    fill="#e6e6e6"
                    fontFamily="'JetBrains Mono', Menlo, monospace"
                    fontSize={11}
                  >
                    {label.length > 56 ? label.slice(0, 53) + "…" : label}
                  </text>
                </g>
              );
            })()}
          </svg>
        )}
        </div>

        {selectedNode && (
          <NodeInfoCard
            key={selectedNode}
            symbol={selectedNode}
            isFocal={selectedNode === symbol}
            onClose={() => setSelectedNode(null)}
            onRecenter={(s) => {
              onSelect(s);
              // setSelectedNode cleared by the data-load effect; nothing more to do.
            }}
            onOpenResearch={(s) => onOpenResearch?.(s)}
          />
        )}
      </div>

      <div className="panel p-2 text-[11px] text-terminal-dim flex items-center gap-4">
        <span>
          <span className="inline-block w-3 h-3 align-middle mr-1 border border-terminal-amber bg-[#3a2900]" />
          focal
        </span>
        <span>
          <span className="inline-block w-3 h-3 align-middle mr-1 border border-[#33b1ff] bg-[#0a1a25]" />
          selected
        </span>
        <span>
          <span className="inline-block w-3 h-3 align-middle mr-1 border border-[#444] bg-terminal-panel" />
          related
        </span>
        <span className="text-terminal-amber">→</span>
        <span>arrow points from supplier to customer (goods-flow direction)</span>
        <span className="ml-auto">
          click a node to preview · hover an edge to see the product · Esc to close
        </span>
      </div>
    </div>
  );
}

// ---- Side info card: quote + 1mo sparkline + actions ----
function NodeInfoCard({
  symbol,
  isFocal,
  onClose,
  onRecenter,
  onOpenResearch,
}: {
  symbol: string;
  isFocal: boolean;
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
    Promise.allSettled([
      api.quote(symbol),
      api.history(symbol, "1mo", "1d"),
    ])
      .then(([q, h]) => {
        if (cancelled) return;
        if (q.status === "fulfilled") {
          setQuote(q.value);
        } else {
          // Quote endpoint returns structured 404 / 503; we just show the message.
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

  return (
    <div className="panel w-[280px] min-h-0 flex flex-col">
      <div className="panel-header">
        <span className="text-terminal-amber font-bold tracking-wider">
          {symbol}
        </span>
        <button
          onClick={onClose}
          className="text-terminal-dim hover:text-terminal-text text-xs"
          title="Close (Esc)"
        >
          ×
        </button>
      </div>
      <div className="p-2 text-xs flex-1 overflow-auto">
        {loading && <div className="text-terminal-dim">loading…</div>}

        {!loading && err && !quote && (
          <div className="text-terminal-red mb-2">{err}</div>
        )}

        {quote && (
          <>
            <div className="text-terminal-dim text-[11px] mb-2 truncate" title={quote.name || symbol}>
              {quote.name || symbol}
            </div>
            <div className="flex items-baseline gap-2 mb-2">
              <span className="text-xl font-bold num">{fmtNum(quote.last, 2)}</span>
              <span className={`text-xs num ${colorClass(quote.change)}`}>
                {quote.change !== null
                  ? (quote.change >= 0 ? "+" : "") + quote.change.toFixed(2)
                  : "—"}
              </span>
              <span className={`text-xs num ${colorClass(quote.change_pct)}`}>
                {fmtPct(quote.change_pct)}
              </span>
              <span className="text-[10px] text-terminal-dim ml-auto">
                {quote.currency}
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
            title="Make this the focal node of the graph"
          >
            ↻ re-center graph here
          </button>
        )}
        <button
          onClick={() => onOpenResearch(symbol)}
          className="btn w-full"
          title="Open this ticker in the Research view (chart + quote + fundamentals)"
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
