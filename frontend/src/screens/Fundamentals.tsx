import { Fundamentals } from "../panels/Fundamentals";
import { useTerminal } from "../lib/terminal-context";

export default function FundamentalsScreen() {
  const { symbol, setSymbol } = useTerminal();
  return <Fundamentals symbol={symbol} onSelect={setSymbol} />;
}
