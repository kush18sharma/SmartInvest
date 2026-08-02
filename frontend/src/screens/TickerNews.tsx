import { News } from "../panels/News";
import { useTerminal } from "../lib/terminal-context";

export default function TickerNewsScreen() {
  const { symbol } = useTerminal();
  return <News symbol={symbol} />;
}
