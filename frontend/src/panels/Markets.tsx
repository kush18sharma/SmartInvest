import { useState } from "react";
import {
  useAddBlockSymbols,
  useMarketBoard,
  useRemoveBlockSymbol,
} from "../lib/queries";
import { MarketTable } from "./MarketTable";

interface Props {
  activeSymbol: string;
  onSelect: (symbol: string) => void;
}

const REFRESH_OPTIONS = [
  { label: "OFF", ms: false as const },
  { label: "60S", ms: 60_000 },
  { label: "10M", ms: 600_000 },
];

/**
 * Every board on one screen, from a single request.
 *
 * The whole screen is one `useMarketBoard()` call rather than one per block:
 * the backend unions the symbols and makes a single batched upstream call, so
 * ninety quotes cost one round-trip instead of nine.
 */
export function Markets({ activeSymbol, onSelect }: Props) {
  const [refresh, setRefresh] = useState<number | false>(60_000);

  const board = useMarketBoard([], { refetchInterval: refresh });
  const blocks = board.data?.blocks ?? [];

  const addSymbols = useAddBlockSymbols();
  const removeSymbol = useRemoveBlockSymbol();

  const err = board.error ? (board.error as Error).message : null;

  return (
    <div className="h-full min-w-0 flex flex-col">
      <div className="panel-header shrink-0">
        <span>Global Markets</span>
        <div className="flex items-center gap-2 flex-wrap justify-end min-w-0">
          <span className="text-terminal-dim normal-case">
            {board.data ? `as of ${localTime(board.data.as_of)}` : "—"}
          </span>
          <span className="flex items-center gap-1">
            <span className="text-terminal-dim">Auto</span>
            {REFRESH_OPTIONS.map((o) => (
              <button
                key={o.label}
                onClick={() => setRefresh(o.ms)}
                className={`btn ${
                  refresh === o.ms ? "border-terminal-amber text-terminal-amber" : ""
                }`}
              >
                {o.label}
              </button>
            ))}
          </span>
          <button
            onClick={() => board.refetch()}
            className={`btn ${board.isFetching ? "text-terminal-amber" : ""}`}
          >
            {board.isFetching ? "Loading" : "Refresh"}
          </button>
        </div>
      </div>

      {err && <div className="px-2 py-1 text-xs text-terminal-red">{err}</div>}

      <div className="flex-1 min-h-0 overflow-y-auto p-1">
        <div className="grid grid-cols-1 xl:grid-cols-2 2xl:grid-cols-3 gap-1">
          {blocks.map((block) => (
            // Fixed height per block so the grid stays a grid: without it a
            // thirteen-row board would stretch its whole row.
            <div key={block.id} className="h-[320px] min-w-0 flex">
              <MarketTable
                title={block.title}
                rows={block.rows}
                activeSymbol={activeSymbol}
                onSelect={onSelect}
                loading={board.isFetching}
                onAdd={(symbols) =>
                  addSymbols.mutateAsync({ block: block.id, symbols })
                }
                onRemove={(row) =>
                  removeSymbol.mutate({ block: block.id, itemId: row.id })
                }
              />
            </div>
          ))}
          {blocks.length === 0 && (
            <div className="p-3 text-xs text-terminal-dim">
              {board.isLoading ? "Loading boards…" : "No boards configured."}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function localTime(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleTimeString();
}
