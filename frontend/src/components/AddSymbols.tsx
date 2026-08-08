import { useState } from "react";

export interface AddOutcome {
  skipped?: { symbol: string; reason: string }[];
}

interface Props {
  /** Takes the raw box contents — one symbol or a pasted list. */
  onAdd: (symbols: string) => Promise<AddOutcome | void>;
  /** Called once the box has nothing left to say, and on Escape. */
  onClose: () => void;
  placeholder?: string;
}

/**
 * The add box behind every editable symbol list: the quote boards, the
 * watchlist, the earnings calendar.
 *
 * Partial success is the normal case rather than an error — paste eight
 * tickers where two are already tracked and you want the other six in, with a
 * note about the two. So the box stays open to explain the remainder instead
 * of failing the lot, and closes when there is nothing left to explain.
 */
export function AddSymbols({
  onAdd,
  onClose,
  placeholder = "One or more symbols: ^KS11, EURJPY=X, NVDA",
}: Props) {
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    const symbols = draft.trim();
    if (!symbols) return;
    setError(null);
    try {
      const skipped = (await onAdd(symbols))?.skipped ?? [];
      setDraft("");
      if (skipped.length === 0) {
        onClose();
        return;
      }
      setError(skipped.map((s) => `${s.symbol}: ${s.reason}`).join(" · "));
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <>
      <div className="p-1 border-b border-terminal-border flex gap-1">
        <input
          autoFocus
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") submit();
            if (e.key === "Escape") onClose();
          }}
          placeholder={placeholder}
          className="input flex-1 min-w-0"
          spellCheck={false}
          autoComplete="off"
        />
        <button onClick={submit} className="btn-amber shrink-0">
          Add
        </button>
      </div>
      {error && (
        <div className="px-2 py-1 text-[11px] text-terminal-red break-words">
          {error}
        </div>
      )}
    </>
  );
}
