import { Dependencies } from "../panels/Dependencies";
import { useTerminal } from "../lib/terminal-context";

export default function DependenciesScreen() {
  const { symbol, setSymbol, navigate } = useTerminal();
  return (
    <Dependencies
      symbol={symbol}
      onSelect={setSymbol}
      onOpenResearch={(s) => navigate("research", s)}
    />
  );
}
