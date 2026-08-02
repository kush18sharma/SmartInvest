import {
  DockviewReact,
  type DockviewApi,
  type DockviewReadyEvent,
  type DockviewTheme,
  type IDockviewPanelProps,
} from "dockview-react";
import { Suspense, useCallback, useEffect, useRef, type FunctionComponent } from "react";
import { apiExt } from "../lib/api-ext";
import { applyDefaultLayout, isRestorableLayout, retitlePanels } from "../lib/dock-layout";
import { SCREENS } from "../lib/screens";
import { useTerminal } from "../lib/terminal-context";

/**
 * dockview reads its colours from --dv-* variables on this class, which
 * index.css maps onto the terminal-* palette.
 */
const THEME: DockviewTheme = {
  name: "investsmart",
  className: "dockview-theme-investsmart",
  colorScheme: "dark",
  dndPanelOverlay: "group",
};

/**
 * One dock component per registered screen, built once at module scope: React
 * remounts a panel whenever its component identity changes, which would throw
 * away that panel's state on every render of the dock.
 */
const COMPONENTS: Record<string, FunctionComponent<IDockviewPanelProps>> =
  Object.fromEntries(
    SCREENS.map((screen) => {
      const Screen = screen.component;
      const Panel: FunctionComponent<IDockviewPanelProps> = () => (
        <div className="h-full min-h-0 min-w-0 overflow-hidden">
          <Suspense
            fallback={
              <div className="h-full flex items-center justify-center text-terminal-dim text-xs">
                Loading {screen.title}…
              </div>
            }
          >
            <Screen />
          </Suspense>
        </div>
      );
      Panel.displayName = `DockPanel(${screen.id})`;
      return [screen.id, Panel];
    })
  );

const SAVE_DEBOUNCE_MS = 750;

export function Dock() {
  const { symbol, attachDock } = useTerminal();
  // onReady fires once; reading the symbol through a ref keeps the callback
  // from depending on it and re-running the restore on every symbol change.
  const symbolRef = useRef(symbol);
  symbolRef.current = symbol;

  const onReady = useCallback(
    (event: DockviewReadyEvent) => {
      const api: DockviewApi = event.api;
      attachDock(api);

      let restored = false;
      let saveTimer: number | undefined;

      const persist = () => {
        window.clearTimeout(saveTimer);
        saveTimer = window.setTimeout(() => {
          // A layout we failed to save is not worth interrupting the user
          // over; the next arrangement change retries.
          apiExt.layout
            .save(api.toJSON() as unknown as Record<string, unknown>)
            .catch(() => {});
        }, SAVE_DEBOUNCE_MS);
      };

      apiExt.layout
        .get()
        .then(({ layout }) => {
          if (!isRestorableLayout(layout)) return;
          try {
            api.fromJSON(layout);
            restored = true;
          } catch {
            // A partial fromJSON leaves orphaned groups behind, so start clean.
            api.clear();
          }
        })
        .catch(() => {})
        .finally(() => {
          if (restored) retitlePanels(api, symbolRef.current);
          else applyDefaultLayout(api, symbolRef.current);
          // Subscribed only once the restore has settled, so replaying a saved
          // layout does not immediately write it straight back.
          api.onDidLayoutChange(persist);
        });
    },
    [attachDock]
  );

  useEffect(() => () => attachDock(null), [attachDock]);

  return (
    <DockviewReact
      components={COMPONENTS}
      theme={THEME}
      onReady={onReady}
      className="h-full"
    />
  );
}
