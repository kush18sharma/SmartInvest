import { PaperTrading } from "../panels/PaperTrading";
import { useTerminal } from "../lib/terminal-context";

export default function PaperTradingScreen() {
  const { symbol, setSymbol } = useTerminal();
  return <PaperTrading symbol={symbol} onSelect={setSymbol} />;
}
