import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";

/**
 * The active symbol and the current screen, shared by every panel.
 *
 * Panels used to receive `symbol` and `onSelect` as props threaded down from
 * Terminal.tsx. That only works while every panel is a child of a single view;
 * once panels are docked independently they no longer share a parent, so the
 * state has to live somewhere both can reach.
 */
export interface TerminalState {
  symbol: string;
  /** Change the active symbol without leaving the current screen. */
  setSymbol: (symbol: string) => void;
  screen: string;
  /** Switch screens, optionally setting the symbol in the same commit. */
  navigate: (screen: string, symbol?: string) => void;
}

const TerminalContext = createContext<TerminalState | null>(null);

export function TerminalProvider({
  children,
  initialSymbol = "AAPL",
  initialScreen = "research",
}: {
  children: ReactNode;
  initialSymbol?: string;
  initialScreen?: string;
}) {
  const [symbol, setSymbolRaw] = useState(initialSymbol);
  const [screen, setScreen] = useState(initialScreen);

  const setSymbol = useCallback((next: string) => {
    setSymbolRaw(next.trim().toUpperCase());
  }, []);

  const navigate = useCallback((nextScreen: string, nextSymbol?: string) => {
    if (nextSymbol) setSymbolRaw(nextSymbol.trim().toUpperCase());
    setScreen(nextScreen);
  }, []);

  const value = useMemo<TerminalState>(
    () => ({ symbol, setSymbol, screen, navigate }),
    [symbol, setSymbol, screen, navigate]
  );

  return <TerminalContext.Provider value={value}>{children}</TerminalContext.Provider>;
}

export function useTerminal(): TerminalState {
  const ctx = useContext(TerminalContext);
  if (!ctx) throw new Error("useTerminal must be used inside a TerminalProvider");
  return ctx;
}
