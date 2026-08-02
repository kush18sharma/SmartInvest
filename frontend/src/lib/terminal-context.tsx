import type { DockviewApi } from "dockview";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { apiExt } from "./api-ext";
import { applyDefaultLayout, retitlePanels } from "./dock-layout";
import { getScreen, screenTitle } from "./screens";

/** Where a newly opened screen lands relative to the focused one. */
export type OpenPlacement = "tab" | "right" | "left" | "above" | "below";

/**
 * The active symbol and the dock, shared by every panel.
 *
 * Panels used to receive `symbol` and `onSelect` as props threaded down from
 * Terminal.tsx. That works only while every panel is a child of a single view;
 * docked panels have no common parent, so the state lives here instead.
 *
 * Navigation is expressed here rather than in the dock component so callers
 * keep saying "open Dependencies" and stay unaware of dockview.
 */
export interface TerminalState {
  symbol: string;
  setSymbol: (symbol: string) => void;
  /** Id of the focused dock panel, or null before the dock is ready. */
  activeScreen: string | null;
  /** Focus the screen if it is already open, otherwise add it to the dock. */
  navigate: (screen: string, symbol?: string, placement?: OpenPlacement) => void;
  closeScreen: (screen: string) => void;
  /** Discard the saved arrangement and rebuild the default one. */
  resetLayout: () => void;
  /** Set by the dock once dockview hands us its api. */
  attachDock: (api: DockviewApi | null) => void;
}

const TerminalContext = createContext<TerminalState | null>(null);

export function TerminalProvider({
  children,
  initialSymbol = "AAPL",
}: {
  children: ReactNode;
  initialSymbol?: string;
}) {
  const [symbol, setSymbolRaw] = useState(initialSymbol);
  const [activeScreen, setActiveScreen] = useState<string | null>(null);
  const dockRef = useRef<DockviewApi | null>(null);

  const setSymbol = useCallback((next: string) => {
    setSymbolRaw(next.trim().toUpperCase());
  }, []);

  const attachDock = useCallback((api: DockviewApi | null) => {
    dockRef.current = api;
  }, []);

  const navigate = useCallback(
    (screenId: string, nextSymbol?: string, placement: OpenPlacement = "tab") => {
      if (nextSymbol) setSymbolRaw(nextSymbol.trim().toUpperCase());

      const api = dockRef.current;
      const screen = getScreen(screenId);
      if (!api || !screen) return;

      const existing = api.getPanel(screenId);
      if (existing) {
        existing.api.setActive();
        return;
      }

      const reference = api.activePanel?.id;
      api.addPanel({
        id: screen.id,
        component: screen.id,
        // Uses the symbol we were just handed, not `symbol` — that state
        // update has not landed yet on this tick.
        title: screenTitle(screen, (nextSymbol ?? symbol).trim().toUpperCase()),
        position:
          placement === "tab" || !reference
            ? undefined
            : { direction: placement, referencePanel: reference },
      });
    },
    [symbol]
  );

  const closeScreen = useCallback((screenId: string) => {
    dockRef.current?.getPanel(screenId)?.api.close();
  }, []);

  const resetLayout = useCallback(() => {
    const api = dockRef.current;
    if (!api) return;
    // Rebuild first so the user sees the result even if the delete fails; the
    // dock's own change handler will overwrite the stored copy either way.
    applyDefaultLayout(api, symbol);
    apiExt.layout.reset().catch(() => {});
  }, [symbol]);

  // Dock tabs for symbol-scoped screens carry the symbol, so they all need
  // relabelling when it changes.
  useEffect(() => {
    const api = dockRef.current;
    if (api) retitlePanels(api, symbol);
  }, [symbol]);

  // Kept as state (not a ref) because the nav bar highlights from it.
  const trackActive = useCallback((id: string | null) => setActiveScreen(id), []);

  const value = useMemo<TerminalState>(
    () => ({
      symbol,
      setSymbol,
      activeScreen,
      navigate,
      closeScreen,
      resetLayout,
      attachDock,
    }),
    [symbol, setSymbol, activeScreen, navigate, closeScreen, resetLayout, attachDock]
  );

  return (
    <TerminalContext.Provider value={value}>
      <ActiveScreenTracker onChange={trackActive} dockRef={dockRef} />
      {children}
    </TerminalContext.Provider>
  );
}

/**
 * Bridges dockview's focus event into React state. Split out so the provider
 * itself does not re-render on every subscription attempt.
 */
function ActiveScreenTracker({
  onChange,
  dockRef,
}: {
  onChange: (id: string | null) => void;
  dockRef: React.MutableRefObject<DockviewApi | null>;
}) {
  useEffect(() => {
    let disposed = false;
    let disposable: { dispose: () => void } | undefined;

    // The dock attaches asynchronously (dockview calls onReady after mount),
    // so poll briefly rather than racing it.
    const timer = setInterval(() => {
      const api = dockRef.current;
      if (!api || disposed) return;
      clearInterval(timer);
      onChange(api.activePanel?.id ?? null);
      disposable = api.onDidActivePanelChange((e) => onChange(e.panel?.id ?? null));
    }, 50);

    return () => {
      disposed = true;
      clearInterval(timer);
      disposable?.dispose();
    };
  }, [onChange, dockRef]);

  return null;
}

export function useTerminal(): TerminalState {
  const ctx = useContext(TerminalContext);
  if (!ctx) throw new Error("useTerminal must be used inside a TerminalProvider");
  return ctx;
}
