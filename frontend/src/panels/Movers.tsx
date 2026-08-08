import { useState } from "react";
import { useElementSize } from "../hooks/useElementSize";
import type { MoverRow } from "../lib/api-ext";
import { colorClass, fmtPctSigned, fmtPrice } from "../lib/format";
import {
  useAddBlockSymbol,
  useMarketBlocks,
  useMoverCoverage,
  useMovers,
  useRemoveBlockSymbol,
} from "../lib/queries";

interface Props {
  activeSymbol: string;
  onSelect: (symbol: string) => void;
}

/** Below this the two tables stop being two tables. */
const TWO_UP_ABOVE = 560;

/**
 * The day's extremes for one index, with the set of indices on offer editable
 * in the header.
 *
 * Measures its own box rather than the viewport: on a canvas this can be a
 * third of the width on a wide monitor, and a `xl:` breakpoint would keep it in
 * two columns of about ten characters each.
 */
export function Movers({ activeSymbol, onSelect }: Props) {
  const [ref, { width }] = useElementSize<HTMLDivElement>();
  const [pickedIndex, setPickedIndex] = useState<string | null>(null);

  const block = useMarketBlocks(["movers"]);
  const chips = block.data?.blocks[0]?.items ?? [];
  // Derived, not stored: removing the selected chip must not leave the panel
  // pointing at an index that is no longer there.
  const selected = chips.find((c) => c.symbol === pickedIndex) ?? chips[0];

  const movers = useMovers(selected?.symbol ?? "", 8);
  const addSymbol = useAddBlockSymbol();
  const removeSymbol = useRemoveBlockSymbol();

  const error = selected
    ? movers.error
      ? (movers.error as Error).message
      : null
    : "Pick an index to see its movers.";

  return (
    <div
      ref={ref}
      className="panel h-full min-w-0 flex flex-col overflow-hidden"
    >
      <div className="panel-header">
        <span className="shrink-0">Movers</span>
        <div className="flex items-center gap-1 flex-wrap justify-end min-w-0">
          {chips.map((chip) => {
            const isActive = chip.symbol === selected?.symbol;
            return (
              <span
                key={chip.id}
                className={`group flex items-center border px-1.5 py-0.5 cursor-pointer ${
                  isActive
                    ? "border-terminal-amber text-terminal-amber"
                    : "border-terminal-border text-terminal-dim hover:text-terminal-text"
                }`}
                onClick={() => setPickedIndex(chip.symbol)}
              >
                {chip.label || chip.symbol}
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    removeSymbol.mutate({ block: "movers", itemId: chip.id });
                  }}
                  className="ml-1 opacity-0 group-hover:opacity-100 text-terminal-red"
                  title={`Stop tracking ${chip.symbol}`}
                >
                  ×
                </button>
              </span>
            );
          })}
          <IndexPicker
            exclude={chips.map((c) => c.symbol)}
            onPick={(symbol, label) =>
              addSymbol.mutate({ block: "movers", symbol, label })
            }
          />
        </div>
      </div>

      <div
        className={`flex-1 min-h-0 overflow-y-auto grid gap-px bg-terminal-border ${
          width === 0 || width > TWO_UP_ABOVE ? "grid-cols-2" : "grid-cols-1"
        }`}
      >
        <MoversTable
          title="Gainers"
          rows={movers.data?.gainers ?? []}
          loading={movers.isFetching}
          error={error}
          onSelect={onSelect}
          activeSymbol={activeSymbol}
        />
        <MoversTable
          title="Losers"
          rows={movers.data?.losers ?? []}
          loading={movers.isFetching}
          error={error}
          onSelect={onSelect}
          activeSymbol={activeSymbol}
        />
      </div>
    </div>
  );
}

function MoversTable({
  title,
  rows,
  loading,
  error,
  activeSymbol,
  onSelect,
}: {
  title: string;
  rows: MoverRow[];
  loading: boolean;
  error: string | null;
  activeSymbol: string;
  onSelect: (symbol: string) => void;
}) {
  return (
    <div className="bg-terminal-panel min-w-0">
      <div className="px-2 py-1 text-[10px] uppercase tracking-wider text-terminal-dim border-b border-terminal-border">
        {title}
      </div>
      {error && <div className="p-2 text-xs text-terminal-red">{error}</div>}
      {!error && rows.length === 0 && (
        <div className="p-2 text-xs text-terminal-dim">
          {loading ? "Loading…" : "Nothing above the noise floor right now."}
        </div>
      )}
      <table className="w-full table-fixed text-xs">
        <colgroup>
          <col style={{ width: "24%" }} />
          <col style={{ width: "38%" }} />
          <col style={{ width: "19%" }} />
          <col style={{ width: "19%" }} />
        </colgroup>
        <tbody>
          {rows.map((r) => (
            <tr
              key={r.symbol}
              onClick={() => onSelect(r.symbol)}
              className={`cursor-pointer border-b border-terminal-border ${
                r.symbol === activeSymbol
                  ? "bg-terminal-border"
                  : "hover:bg-terminal-panelAlt"
              }`}
            >
              <td className="px-2 py-1 font-bold truncate">{r.symbol}</td>
              <td className="px-2 py-1 truncate text-terminal-dim" title={r.name}>
                {r.name}
              </td>
              <td className="px-2 py-1 text-right num truncate">{fmtPrice(r.last)}</td>
              <td
                className={`px-2 py-1 text-right num truncate ${colorClass(
                  r.change_pct
                )}`}
              >
                {fmtPctSigned(r.change_pct)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Movers are region-scoped screens with hand-tuned floors, so only the indices
 * the backend has bounds for can be tracked — hence a picker rather than the
 * free-text add the boards use.
 */
function IndexPicker({
  exclude,
  onPick,
}: {
  exclude: string[];
  onPick: (symbol: string, label: string) => void;
}) {
  const coverage = useMoverCoverage();
  const options = (coverage.data?.indices ?? []).filter(
    (i) => !exclude.includes(i.symbol)
  );
  if (options.length === 0) return null;

  return (
    <select
      value=""
      onChange={(e) => {
        const hit = options.find((o) => o.symbol === e.target.value);
        if (hit) onPick(hit.symbol, hit.label);
      }}
      className="input py-0.5 normal-case"
      title="Track another index"
    >
      <option value="">+ index</option>
      {options.map((o) => (
        <option key={o.symbol} value={o.symbol}>
          {o.label}
        </option>
      ))}
    </select>
  );
}
