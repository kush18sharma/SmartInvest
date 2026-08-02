import { Chart } from "../panels/Chart";
import { useTerminal } from "../lib/terminal-context";

export default function ChartScreen() {
  const { symbol } = useTerminal();
  return <Chart symbol={symbol} />;
}
