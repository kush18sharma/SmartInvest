/**
 * Typed API client. All requests go to /api/* and are proxied to the local
 * backend by Vite during dev. Same-origin in prod.
 */

const BASE = "/api";

/**
 * Error carrying the backend's structured `detail` alongside the message.
 *
 * Some endpoints (notably /quote/{symbol}) return an object detail with a
 * machine-readable `kind` and a list of suggested alternative tickers. Callers
 * that only want a message can keep reading `.message`.
 */
export class ApiError extends Error {
  readonly status: number;
  readonly kind: string;
  readonly suggestions: string[];

  constructor(message: string, status: number, detail?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;

    const d = detail as { kind?: string; suggestions?: unknown } | null;
    const isObjectDetail = !!d && typeof d === "object";
    this.kind =
      (isObjectDetail && typeof d.kind === "string" && d.kind) ||
      (status === 503 ? "upstream_unavailable" : "other");
    this.suggestions =
      isObjectDetail && Array.isArray(d.suggestions)
        ? d.suggestions.filter((s): s is string => typeof s === "string")
        : [];
  }
}

export async function http<T>(path: string, opts: RequestInit = {}): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    ...opts,
    headers: {
      "Content-Type": "application/json",
      ...(opts.headers || {}),
    },
  });
  if (!res.ok) {
    let msg = `${res.status} ${res.statusText}`;
    let detail: unknown = null;
    try {
      const body = await res.json();
      detail = body?.detail ?? null;
      if (typeof detail === "string") {
        msg = detail;
      } else if (detail && typeof detail === "object") {
        msg = (detail as { message?: string }).message || msg;
      } else if (body?.message) {
        msg = body.message;
      }
    } catch {
      /* ignore parse errors — fall back to the status line */
    }
    throw new ApiError(msg, res.status, detail);
  }
  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

// ---- types ----
export interface Quote {
  symbol: string;
  name: string | null;
  last: number | null;
  previous_close: number | null;
  change: number | null;
  change_pct: number | null;
  day_high: number | null;
  day_low: number | null;
  year_high: number | null;
  year_low: number | null;
  volume: number | null;
  market_cap: number | null;
  currency: string;
  sector: string | null;
  industry: string | null;
  pe: number | null;
  pb: number | null;
  dividend_yield: number | null;
}

export interface Bar {
  // ISO date string ("YYYY-MM-DD") for daily+ intervals,
  // Unix timestamp (seconds, UTC) for intraday intervals.
  time: string | number;
  open: number | null;
  high: number | null;
  low: number | null;
  close: number | null;
  volume: number;
}

export interface WatchlistItem {
  id: number;
  symbol: string;
  note: string;
  name: string | null;
  last: number | null;
  change: number | null;
  change_pct: number | null;
  volume: number | null;
  currency: string;
  market_cap: number | null;
  sector: string | null;
}

export interface SearchResult {
  symbol: string;
  name: string;
  exchange: string;
  type: string;
}

export interface Ratios {
  symbol: string;
  pe: number | null;
  forward_pe: number | null;
  pb: number | null;
  ps: number | null;
  ev_ebitda: number | null;
  peg: number | null;
  roe: number | null;
  roa: number | null;
  debt_equity: number | null;
  current_ratio: number | null;
  quick_ratio: number | null;
  gross_margin: number | null;
  operating_margin: number | null;
  profit_margin: number | null;
  fcf: number | null;
  market_cap: number | null;
  enterprise_value: number | null;
  dividend_yield: number | null;
  payout_ratio: number | null;
  earnings_growth: number | null;
  revenue_growth: number | null;
  book_value: number | null;
  eps_ttm: number | null;
  eps_fwd: number | null;
  sector: string | null;
  industry: string | null;
  currency: string | null;
}

export interface Quality {
  symbol: string;
  eps_history: number[];
  revenue_history: number[];
  fcf_history: number[];
  eps_growth_5y_pct: number | null;
  rev_growth_5y_pct: number | null;
  fcf_positive_years: number;
  fcf_total_years: number;
  consecutive_dividend_years: number;
  flags: { level: "good" | "warn" | "bad"; label: string; detail: string }[];
}

export interface Valuation {
  symbol: string;
  current_price: number | null;
  eps_ttm: number | null;
  book_value: number | null;
  fcf_per_share: number | null;
  graham_number: number | null;
  dcf: number | null;
  assumptions: {
    growth_rate: number;
    discount_rate: number;
    terminal_growth: number;
  };
}

export interface Statements {
  symbol: string;
  income_statement: Record<string, Record<string, number | null>>;
  balance_sheet: Record<string, Record<string, number | null>>;
  cash_flow: Record<string, Record<string, number | null>>;
}

export interface NewsItem {
  title: string;
  link: string;
  published: string;
  summary: string;
  source: string;
}

/** Regions the backend has feeds for. Anything else falls back to US. */
export type NewsRegion = "WORLD" | "US" | "INDIA";

export interface Position {
  symbol: string;
  asset_class: string;
  currency: string;
  quantity: number;
  avg_cost: number | null;
  last_price: number | null;
  cost_basis: number;
  market_value: number | null;
  unrealized_gain: number | null;
  unrealized_gain_pct: number | null;
  realized_gain: number;
  sector: string | null;
}

export interface Transaction {
  id: number;
  symbol: string;
  side: "BUY" | "SELL";
  quantity: number;
  price: number;
  fees: number;
  currency: string;
  trade_date: string;
  notes: string;
  /** 'REAL' for a trade you entered, 'PAPER' for one mirrored from the paper broker. */
  source: "REAL" | "PAPER";
  created_at: string;
}

export interface AllocationBucket {
  key: string;
  value: number;
  pct: number;
}

export interface Allocation {
  total_market_value: number;
  by_sector: AllocationBucket[];
  by_geography: AllocationBucket[];
  by_asset_class: AllocationBucket[];
  concentration_warnings: { type: string; label: string; pct: number; message: string }[];
}

export interface ScreenerRow {
  symbol: string;
  snapshot_date: string;
  sector: string | null;
  industry: string | null;
  market_cap: number | null;
  pe: number | null;
  pb: number | null;
  ps: number | null;
  ev_ebitda: number | null;
  roe: number | null;
  debt_equity: number | null;
  current_ratio: number | null;
  fcf_yield: number | null;
  dividend_yield: number | null;
  payout_ratio: number | null;
  rev_growth_5y: number | null;
  eps_growth_5y: number | null;
}

export interface Filter {
  column: string;
  op: ">" | "<" | ">=" | "<=" | "=" | "!=";
  value: number;
}

export interface SavedScreen {
  id: number;
  name: string;
  universe: string;
  filters: Filter[];
  created_at: string;
}

export interface AlertRow {
  id: number;
  symbol: string;
  metric: string;
  operator: string;
  threshold: number;
  triggered_at: string | null;
  is_active: number;
  created_at: string;
}

export interface RealizedLot {
  symbol: string;
  buy_date: string;
  sell_date: string;
  quantity: number;
  buy_price: number;
  sell_price: number;
  cost: number;
  proceeds: number;
  gain: number;
  holding_days: number;
  term: "STCG" | "LTCG";
  currency: string;
  jurisdiction: "INDIA" | "US";
}

export interface PerfPoint {
  date: string;
  value: number;
}

export interface PerformanceResponse {
  series: Record<string, PerfPoint[]>;
  benchmarks: Record<string, PerfPoint[]>;
  period: string;
}

// ---- endpoints ----
export const api = {
  health: () => http<{ status: string; version: string }>("/health"),

  quote: (sym: string) => http<Quote>(`/quote/${encodeURIComponent(sym)}`),
  history: (sym: string, period = "1y", interval = "1d") =>
    http<{ symbol: string; period: string; interval: string; bars: Bar[] }>(
      `/quote/${encodeURIComponent(sym)}/history?period=${period}&interval=${interval}`
    ),
  search: (q: string, limit = 10) =>
    http<{ query: string; results: SearchResult[] }>(
      `/quote?q=${encodeURIComponent(q)}&limit=${limit}`
    ),

  watchlist: {
    list: () => http<{ items: WatchlistItem[] }>("/watchlist"),
    add: (symbol: string, note = "") =>
      http<{ id: number; symbol: string }>("/watchlist", {
        method: "POST",
        body: JSON.stringify({ symbol, note }),
      }),
    remove: (id: number) =>
      http<{ deleted: number }>(`/watchlist/${id}`, { method: "DELETE" }),
  },

  fundamentals: {
    statements: (sym: string) =>
      http<Statements>(`/fundamentals/${encodeURIComponent(sym)}/statements`),
    ratios: (sym: string) =>
      http<Ratios>(`/fundamentals/${encodeURIComponent(sym)}/ratios`),
    quality: (sym: string) =>
      http<Quality>(`/fundamentals/${encodeURIComponent(sym)}/quality`),
    valuation: (
      sym: string,
      growth = 0.08,
      discount = 0.1,
      terminal = 0.03
    ) =>
      http<Valuation>(
        `/fundamentals/${encodeURIComponent(sym)}/valuation?growth_rate=${growth}&discount_rate=${discount}&terminal_growth=${terminal}`
      ),
  },

  news: {
    market: (region: NewsRegion = "US", limit = 20) =>
      http<{ region: string; items: NewsItem[] }>(
        `/news?region=${region}&limit=${limit}`
      ),
    ticker: (sym: string, limit = 20) =>
      http<{ symbol: string; items: NewsItem[] }>(
        `/news/${encodeURIComponent(sym)}?limit=${limit}`
      ),
  },

  portfolio: {
    listTx: () => http<{ transactions: Transaction[] }>("/portfolio/transactions"),
    // `source` is not sent: a transaction entered here is by definition a real
    // one, and the server stamps it.
    addTx: (tx: Omit<Transaction, "id" | "created_at" | "source">) =>
      http<{ id: number }>("/portfolio/transactions", {
        method: "POST",
        body: JSON.stringify(tx),
      }),
    deleteTx: (id: number) =>
      http<{ deleted: number }>(`/portfolio/transactions/${id}`, {
        method: "DELETE",
      }),
    importCsv: async (file: File) => {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch(`${BASE}/portfolio/transactions/import`, {
        method: "POST",
        body: fd,
      });
      if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
      return res.json() as Promise<{ inserted: number; errors: { row: number; error: string }[] }>;
    },
    positions: () => http<{ positions: Position[] }>("/portfolio/positions"),
    summary: () =>
      http<{
        positions_count: number;
        by_currency: Record<
          string,
          { market_value: number; cost_basis: number; unrealized: number; realized: number }
        >;
        positions: Position[];
      }>("/portfolio/summary"),
    allocation: () => http<Allocation>("/portfolio/allocation"),
    realized: () =>
      http<{ lots: RealizedLot[]; summary: Record<string, { gain: number; count: number }> }>(
        "/portfolio/realized"
      ),
    xirr: () =>
      http<{ xirr: Record<string, { xirr_pct: number | null; cashflow_count: number }> }>(
        "/portfolio/xirr"
      ),
    performance: () => http<PerformanceResponse>("/portfolio/performance"),
  },

  screener: {
    run: (
      filters: Filter[],
      universe = "ALL",
      limit = 100,
      sort_by: string | null = null,
      sort_dir: "asc" | "desc" = "desc"
    ) =>
      http<{ results: ScreenerRow[]; count: number }>("/screener/run", {
        method: "POST",
        body: JSON.stringify({ filters, universe, limit, sort_by, sort_dir }),
      }),
    loadUniverse: (universe = "ALL") =>
      http<{ loaded: number; errors: { symbol: string; error: string }[]; snapshot_date: string }>(
        `/screener/load-universe?universe=${universe}`,
        { method: "POST" }
      ),
    saved: () => http<{ screens: SavedScreen[] }>("/screener/saved"),
    save: (name: string, filters: Filter[], universe = "ALL") =>
      http<{ id: number }>("/screener/saved", {
        method: "POST",
        body: JSON.stringify({ name, universe, filters }),
      }),
    delete: (id: number) =>
      http<{ deleted: number }>(`/screener/saved/${id}`, { method: "DELETE" }),
    prebuilt: () =>
      http<{ screens: Record<string, { name: string; filters: Filter[] }> }>(
        "/screener/prebuilt"
      ),
  },

  alerts: {
    list: (active_only = false) =>
      http<{ alerts: AlertRow[] }>(`/alerts?active_only=${active_only}`),
    add: (symbol: string, metric: string, operator: string, threshold: number) =>
      http<{ id: number }>("/alerts", {
        method: "POST",
        body: JSON.stringify({ symbol, metric, operator, threshold }),
      }),
    delete: (id: number) =>
      http<{ deleted: number }>(`/alerts/${id}`, { method: "DELETE" }),
    evaluate: () => http<{ triggered: AlertRow[] }>("/alerts/evaluate", { method: "POST" }),
  },
};
