import { Screener } from "../panels/Screener";
import { useTerminal } from "../lib/terminal-context";

export default function ScreenerScreen() {
  const { navigate } = useTerminal();
  return <Screener onSelect={(s) => navigate("research", s)} />;
}
