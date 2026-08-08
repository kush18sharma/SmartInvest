import { SCREENS, resolveScreen, type Screen } from "./screens";

/**
 * The command bar's grammar, kept separate from the component so it can be
 * reasoned about (and later tested) on its own.
 *
 *   markets                 show the Markets section
 *   fa                      show Research, which is where fundamentals live
 *   msft chart              show Research on MSFT
 *   nvda                    point the current screen at a different symbol
 *
 * Every command lands on exactly one screen: sections replace each other the
 * way browser tabs do, so there is no "where should this open" to express.
 */

export interface ScreenSuggestion {
  kind: "screen";
  screen: Screen;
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

/** A bare word that could plausibly be a ticker, so `msft chart` parses. */
function looksLikeSymbol(token: string): boolean {
  return /^\^?[A-Za-z0-9][A-Za-z0-9.\-&]{0,18}$/.test(token);
}

interface ParsedQuery {
  /** Whatever the user is naming a screen with — may be a partial word. */
  screenTerm: string;
  symbol?: string;
}

/**
 * Splits the input into "which screen" and "for which symbol". Tokens are
 * matched against the registry, so a two-word screen name would still resolve
 * before the symbol slot is considered.
 */
export function parseQuery(input: string): ParsedQuery {
  const tokens = input.trim().split(/\s+/).filter(Boolean);

  // With two words, the one that names a screen wins and the other is read as
  // a symbol — that way both `msft chart` and `chart msft` work.
  if (tokens.length >= 2) {
    const screenIndex = tokens.findIndex((token) => resolveScreen(token));
    if (screenIndex !== -1) {
      const other = tokens.find((_, i) => i !== screenIndex);
      return {
        screenTerm: tokens[screenIndex],
        symbol: other && looksLikeSymbol(other) ? other.toUpperCase() : undefined,
      };
    }
  }

  return { screenTerm: tokens.join(" ") };
}

function matchAlias(screen: Screen, term: string): string | undefined {
  return screen.aliases.find((alias) => alias.startsWith(term));
}

/**
 * Screens whose name or aliases match what has been typed, best first: exact
 * names, then name prefixes, then alias prefixes.
 */
export function screenSuggestions(input: string): ScreenSuggestion[] {
  const { screenTerm, symbol } = parseQuery(input);
  const term = screenTerm.toLowerCase();
  if (!term) return [];

  const scored: Array<{ suggestion: ScreenSuggestion; rank: number }> = [];
  for (const screen of SCREENS) {
    const id = screen.id.toLowerCase();
    const title = screen.title.toLowerCase();
    const alias = matchAlias(screen, term);

    let rank: number | undefined;
    let via: string | undefined;
    if (id === term || screen.aliases.includes(term)) rank = 0;
    else if (id.startsWith(term) || title.startsWith(term)) rank = 1;
    else if (alias) {
      rank = 2;
      via = alias;
    } else if (id.includes(term) || title.includes(term)) rank = 3;

    if (rank === undefined) continue;
    scored.push({ suggestion: { kind: "screen", screen, symbol, via }, rank });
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
  const { screenTerm, symbol } = parseQuery(trimmed);
  if (symbol) return "";
  if (resolveScreen(screenTerm)) return "";
  return trimmed;
}
