import { Earnings } from "../panels/Earnings";
import { useTerminal } from "../lib/terminal-context";

export default function EarningsScreen() {
  const { navigate, symbol } = useTerminal();
  return (
    <div className="h-full p-1">
      <Earnings
        activeSymbol={symbol}
        onSelect={(s) => navigate("research", s)}
      />
    </div>
  );
}
