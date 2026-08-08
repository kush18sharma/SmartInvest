import { Home } from "../panels/Home";
import { useTerminal } from "../lib/terminal-context";

export default function HomeScreen() {
  const { symbol, navigate } = useTerminal();
  // Picking a ticker here is an invitation to go look at it, and Research is
  // the screen that shows one: sections replace each other, so selecting a row
  // has to take you there rather than quietly changing state you cannot see.
  return <Home activeSymbol={symbol} onSelect={(s) => navigate("research", s)} />;
}
