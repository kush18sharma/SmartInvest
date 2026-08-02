import { Watchlist } from "../panels/Watchlist";
import { useTerminal } from "../lib/terminal-context";

export default function WatchlistScreen() {
  const { symbol, setSymbol } = useTerminal();
  return <Watchlist activeSymbol={symbol} onSelect={setSymbol} />;
}
