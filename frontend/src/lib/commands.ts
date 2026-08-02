import { SCREENS, resolveScreen, type Screen } from "./screens";
import type { OpenPlacement } from "./terminal-context";

/**
 * The command bar's grammar, kept separate from the component so it can be
 * reasoned about (and later tested) on its own.
 *
 *   fundamentals            focus Fundamentals, or open it as a tab
 *   fa                      same, via alias
 *   news add                open News beside whatever is focused
 *   msft chart              open Chart on MSFT
 *   nvda                    switch the active symbol
 *
 * Placement verbs only mean anything now that panels can be docked: before
 * Stage 4 every screen replaced the whole view, so "add" had nothing to add to.
 */
const PLACEMENTS: Record<string, OpenPlacement> = {
  add: "right",
  split: "right",
  right: "right",
  left: "left",
  above: "above",
  up: "above",
  below: "below",
  down: "below",
  tab: "tab",
  here: "tab",
};

/** Human label for the placement, shown on the suggestion row. */
const PLACEMENT_LABEL: Record<OpenPlacement, string> = {
  tab: "as tab",
  right: "to the right",
  left: "to the left",
  above: "above",
  below: "below",
};

export interface ScreenSuggestion {
  kind: "screen";
  screen: Screen;
  placement: OpenPlacement;
  /** Symbol typed alongside the screen, if any. */
  symbol?: string;
  /** The alias that matched, when it was not the screen's own name. */
  via?: string;
}

export interface SymbolSuggestion {
  kind: "symbol";
  symbol: string;
  name: string;
  exchange: string;
}

export type Suggestion = ScreenSuggestion | SymbolSuggestion;

export function placementLabel(placement: OpenPlacement): string {
  return PLACEMENT_LABEL[placement];
}

/** A bare word that could plausibly be a ticker, so `msft chart` parses. */
function looksLikeSymbol(token: string): boolean {
  return /^\^?[A-Za-z0-9][A-Za-z0-9.\-&]{0,18}$/.test(token);
}

interface ParsedQuery {
  /** Whatever the user is naming a screen with — may be a partial word. */
  screenTerm: string;
  placement: OpenPlacement;
  /** True once a placement verb has been typed in full. */
  explicitPlacement: boolean;
  symbol?: string;
}

/**
 * Splits the input into "which screen", "where to put it" and "for which
 * symbol". Tokens are matched greedily against the registry, so a two-word
 * screen name would still resolve before the symbol slot is considered.
 */
export function parseQuery(input: string): ParsedQuery {
  const tokens = input.trim().split(/\s+/).filter(Boolean);
  let placement: OpenPlacement = "tab";
  let explicitPlacement = false;
  let symbol: string | undefined;

  const rest: string[] = [];
  for (const token of tokens) {
    const verb = PLACEMENTS[token.toLowerCase()];
    if (verb && !explicitPlacement) {
      placement = verb;
      explicitPlacement = true;
      continue;
    }
    rest.push(token);
  }

  // With two words left, the one that names a screen wins and the other is
  // read as a symbol — that way both `msft chart` and `chart msft` work.
  if (rest.length >= 2) {
    const screenIndex = rest.findIndex((token) => resolveScreen(token));
    if (screenIndex !== -1) {
      const other = rest.find((_, i) => i !== screenIndex);
      if (other && looksLikeSymbol(other)) symbol = other.toUpperCase();
      return {
        screenTerm: rest[screenIndex],
        placement,
        explicitPlacement,
        symbol,
      };
    }
  }

  return { screenTerm: rest.join(" "), placement, explicitPlacement, symbol };
}

function matchAlias(screen: Screen, term: string): string | undefined {
  return screen.aliases.find((alias) => alias.startsWith(term));
}

/**
 * Screens whose name or aliases match what has been typed, best first: exact
 * names, then name prefixes, then alias prefixes.
 */
export function screenSuggestions(input: string): ScreenSuggestion[] {
  const { screenTerm, placement, explicitPlacement, symbol } = parseQuery(input);
  const term = screenTerm.toLowerCase();

  // An empty term with a placement verb typed ("add") is not yet a command,
  // but listing every screen at that point is exactly the useful thing to do.
  if (!term && !explicitPlacement) return [];

  const scored: Array<{ suggestion: ScreenSuggestion; rank: number }> = [];
  for (const screen of SCREENS) {
    const id = screen.id.toLowerCase();
    const title = screen.title.toLowerCase();
    const alias = term ? matchAlias(screen, term) : undefined;

    let rank: number | undefined;
    let via: string | undefined;
    if (!term) rank = 3;
    else if (id === term || screen.aliases.includes(term)) rank = 0;
    else if (id.startsWith(term) || title.startsWith(term)) rank = 1;
    else if (alias) {
      rank = 2;
      via = alias;
    } else if (id.includes(term) || title.includes(term)) rank = 3;

    if (rank === undefined) continue;
    scored.push({
      suggestion: { kind: "screen", screen, placement, symbol, via },
      rank,
    });
  }

  return scored
    .sort((a, b) => a.rank - b.rank)
    .slice(0, 6)
    .map((s) => s.suggestion);
}

/**
 * Whether the input should also be sent to the symbol search. A query that
 * already parses into a screen command is not a ticker, and searching on it
 * only produces noise under the command it resolved to.
 */
export function symbolSearchTerm(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return "";
  const { screenTerm, symbol, explicitPlacement } = parseQuery(trimmed);
  if (symbol || explicitPlacement) return "";
  if (resolveScreen(screenTerm)) return "";
  return trimmed;
}
