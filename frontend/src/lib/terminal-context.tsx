import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { DEFAULT_SCREEN, getScreen } from "./screens";

/**
 * The active screen and symbol, shared by everything below the header.
 *
 * Only one screen is mounted at a time, so this is the whole of the terminal's
 * navigation state: which section you are looking at, and which company it is
 * looking at. Panels read it through `useTerminal()` rather than having props
 * threaded down, which keeps the composite screens (Research) from having to
 * re-declare the same two props at every level.
 */
export interface TerminalState {
  symbol: string;
  setSymbol: (symbol: string) => void;
  /** Id of the screen filling the work area. */
  screen: string;
  /** Show a screen, optionally pointing it at a different symbol. */
  navigate: (screen: string, symbol?: string) => void;
}

const TerminalContext = createContext<TerminalState | null>(null);

const SESSION_KEY = "investsmart.session";

interface Session {
  screen: string;
  symbol: string;
}

/**
 * Where you were when you last closed the tab. Purely cosmetic state, so a
 * browser that refuses storage (private mode, storage disabled) just starts
 * from the defaults instead of failing.
 */
function readSession(fallbackSymbol: string): Session {
  const fallback = { screen: DEFAULT_SCREEN, symbol: fallbackSymbol };
  try {
    const raw = window.localStorage.getItem(SESSION_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<Session>;
    return {
      // A screen that has since been renamed or removed must not strand the
      // user on a blank work area.
      screen: getScreen(parsed.screen ?? "") ? parsed.screen! : fallback.screen,
      symbol:
        typeof parsed.symbol === "string" && parsed.symbol.trim()
          ? parsed.symbol.trim().toUpperCase()
          : fallback.symbol,
    };
  } catch {
    return fallback;
  }
}

export function TerminalProvider({
  children,
  initialSymbol = "AAPL",
}: {
  children: ReactNode;
  initialSymbol?: string;
}) {
  const [session, setSession] = useState<Session>(() => readSession(initialSymbol));

  const setSymbol = useCallback((next: string) => {
    const symbol = next.trim().toUpperCase();
    if (!symbol) return;
    setSession((s) => (s.symbol === symbol ? s : { ...s, symbol }));
  }, []);

  const navigate = useCallback((screenId: string, nextSymbol?: string) => {
    if (!getScreen(screenId)) return;
    const symbol = nextSymbol?.trim().toUpperCase();
    setSession((s) => ({ screen: screenId, symbol: symbol || s.symbol }));
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    } catch {
      // Not worth surfacing: the terminal works fine, it just forgets.
    }
  }, [session]);

  const value = useMemo<TerminalState>(
    () => ({
      symbol: session.symbol,
      setSymbol,
      screen: session.screen,
      navigate,
    }),
    [session, setSymbol, navigate]
  );

  return <TerminalContext.Provider value={value}>{children}</TerminalContext.Provider>;
}

export function useTerminal(): TerminalState {
  const ctx = useContext(TerminalContext);
  if (!ctx) throw new Error("useTerminal must be used inside a TerminalProvider");
  return ctx;
}
