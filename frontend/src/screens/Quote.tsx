import { QuotePanel } from "../panels/QuotePanel";
import { useTerminal } from "../lib/terminal-context";

export default function QuoteScreen() {
  const { symbol, setSymbol } = useTerminal();
  return <QuotePanel symbol={symbol} onSelect={setSymbol} />;
}
