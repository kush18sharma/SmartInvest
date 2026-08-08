import { ApiError } from "../lib/api";
import { useQuote } from "../lib/queries";

interface Props {
  symbol: string;
}

/**
 * The ticker every symbol-scoped screen is pointed at, and the company behind
 * it.
 *
 * A ticker on its own only reads if you already know it — TSM and
 * HDFCBANK.NS say nothing, and APPL looks close enough to AAPL to act on by
 * mistake. The name comes from the quote those screens fetch anyway, so this
 * is a cache read wherever one is on display and a single request where none
 * is.
 *
 * A ticker upstream has never heard of says so, since that is the answer to
 * "which company is this". Only for a genuine miss: a rate-limited Yahoo means
 * we do not know the name, not that there is no company.
 */
export function ActiveSymbol({ symbol }: Props) {
  const { data, error } = useQuote(symbol);
  const missing = error instanceof ApiError && error.kind === "not_found";

  return (
    <span className="ml-auto flex items-baseline gap-2 min-w-0 text-xs">
      <span className="text-terminal-dim uppercase tracking-wider">Symbol</span>
      <span className="text-terminal-amber font-bold">{symbol}</span>
      {data?.name && (
        <span className="text-terminal-dim truncate max-w-[20rem]" title={data.name}>
          {data.name}
        </span>
      )}
      {missing && (
        <span className="text-terminal-red shrink-0" title="No such ticker upstream">
          not found
        </span>
      )}
    </span>
  );
}
