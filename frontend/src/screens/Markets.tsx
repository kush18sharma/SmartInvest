import { Markets } from "../panels/Markets";
import { useTerminal } from "../lib/terminal-context";

export default function MarketsScreen() {
  const { symbol, navigate } = useTerminal();
  return <Markets activeSymbol={symbol} onSelect={(s) => navigate("research", s)} />;
}
