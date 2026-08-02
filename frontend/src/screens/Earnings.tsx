import { Earnings } from "../panels/Earnings";
import { useTerminal } from "../lib/terminal-context";

export default function EarningsScreen() {
  const { navigate } = useTerminal();
  return (
    <div className="h-full p-1">
      <Earnings onSelect={(s) => navigate("research", s)} />
    </div>
  );
}
