import {
  useAddBlockSymbols,
  useRemoveBlockSymbol,
  useSharedBoard,
} from "../lib/queries";
import { MarketTable } from "./MarketTable";

interface Props {
  /** Which board this shows: "indices", "watchlist", … */
  block: string;
  /** Overrides the server's name for the block. */
  title: string;
  activeSymbol: string;
  onSelect: (symbol: string) => void;
  addHint?: string;
  emptyHint?: string;
}

/**
 * One quote board, wired to the shared request.
 *
 * The Markets screen hands `MarketTable` its rows because it draws nine boards
 * off one fetch and the fetch belongs to the screen. Here each board is a
 * widget that can be on the canvas or not, so it fetches for itself — and every
 * one of them asks for the same block set, so they land on the same cache entry
 * and it stays one request no matter how many are placed.
 */
export function BoardBlock({
  block,
  title,
  activeSymbol,
  onSelect,
  addHint,
  emptyHint,
}: Props) {
  const board = useSharedBoard();
  const addSymbols = useAddBlockSymbols();
  const removeSymbol = useRemoveBlockSymbol();

  const rows = board.data?.blocks.find((b) => b.id === block)?.rows ?? [];

  return (
    <MarketTable
      title={title}
      rows={rows}
      activeSymbol={activeSymbol}
      onSelect={onSelect}
      onRefresh={() => board.refetch()}
      loading={board.isFetching}
      error={board.error ? (board.error as Error).message : null}
      addHint={addHint}
      emptyHint={emptyHint}
      onAdd={(symbols) => addSymbols.mutateAsync({ block, symbols })}
      onRemove={(row) => removeSymbol.mutate({ block, itemId: row.id })}
    />
  );
}
