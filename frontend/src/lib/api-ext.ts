/**
 * Extension types + endpoints added in later iterations.
 * Keeps the original api.ts stable; merged into api.ext.* in components.
 */

const BASE = "/api";

async function http<T>(path: string, opts: RequestInit = {}): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    ...opts,
    headers: {
      "Content-Type": "application/json",
      ...(opts.headers || {}),
    },
  });
  if (!res.ok) {
    let msg = `${res.status} ${res.statusText}`;
    try {
      const body = await res.json();
      if (body && (body.detail || body.message)) {
        msg = body.detail || body.message;
      }
    } catch {
      /* ignore */
    }
    throw new Error(msg);
  }
  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

// ---- Peers ----
export interface PeerRow {
  symbol: string;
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
  snapshot_date: string | null;
}

export interface PeersResponse {
  symbol: string;
  sector: string | null;
  industry: string | null;
  peers: PeerRow[];
  medians: Record<string, number | null>;
  note?: string;
}

// ---- Historical P/E ----
export interface HistoricalPEPoint {
  date: string;
  price: number;
  eps_ttm: number;
  pe: number;
}

export interface HistoricalPEResponse {
  symbol: string;
  current_pe: number | null;
  median_pe: number | null;
  min_pe: number | null;
  max_pe: number | null;
  series: HistoricalPEPoint[];
  years: number;
}

// ---- Research journal ----
export interface NoteRow {
  id: number;
  symbol: string;
  body: string;
  tags: string;
  created_at: string;
  updated_at: string;
}

// ---- Earnings calendar ----
export interface EarningsItem {
  symbol: string;
  name: string | null;
  earnings_date: string | null;
  days_until: number | null;
  eps_estimate: number | null;
  revenue_estimate: number | null;
}

// ---- Notifications ----
export interface NotifierStatus {
  telegram_configured: boolean;
  desktop_supported: boolean;
}

// ---- Supply chain ----
export interface SupplyLink {
  id: number;
  customer: string;   // ticker that BUYS
  supplier: string;   // ticker that SELLS
  product: string;    // human description of the relationship
  source_url: string;
  notes: string;
  created_at: string;
}

export interface SupplyChainResponse {
  symbol: string;
  suppliers: SupplyLink[];   // each row: this symbol BUYS row.product FROM row.supplier
  customers: SupplyLink[];   // each row: row.customer BUYS row.product FROM this symbol
  supplier_count: number;
  customer_count: number;
}

// ---- Supply chain graph (multi-hop network) ----
export interface GraphNode {
  id: string;
  label: string;
  is_focal: boolean;
  // Signed distance from the focal node. Negative = upstream (suppliers),
  // 0 = focal, positive = downstream (customers).
  level: number;
}

export interface GraphEdge {
  id: number;
  source: string;     // supplier ticker (where goods originate)
  target: string;     // customer ticker (where goods go)
  label: string;      // product description
  source_url: string;
}

export interface SupplyGraphResponse {
  symbol: string;
  depth: number;
  nodes: GraphNode[];
  edges: GraphEdge[];
}

// ---- Batch quotes (used by Dependencies panel for per-node 1D change) ----
export interface BatchQuote {
  symbol: string;
  last: number | null;
  change: number | null;
  change_pct: number | null;
  currency: string | null;
}
export type BatchQuoteMap = Record<string, BatchQuote | null>;

// ---- API extensions ----
export const apiExt = {
  peers: (sym: string, limit = 10) =>
    http<PeersResponse>(`/fundamentals/${encodeURIComponent(sym)}/peers?limit=${limit}`),
  historicalPE: (sym: string, years = 8) =>
    http<HistoricalPEResponse>(`/fundamentals/${encodeURIComponent(sym)}/historical-pe?years=${years}`),

  // Pulls 1D-change for a list of tickers in a single round-trip. Backend
  // caps at 50 per call and returns null for any symbol it can't resolve.
  batchQuotes: (symbols: string[]) => {
    const csv = symbols.map((s) => s.trim().toUpperCase()).filter(Boolean).join(",");
    if (!csv) return Promise.resolve({} as BatchQuoteMap);
    return http<BatchQuoteMap>(`/quote/batch?symbols=${encodeURIComponent(csv)}`);
  },

  notes: {
    list: (sym?: string) =>
      http<{ notes: NoteRow[] }>(`/notes${sym ? `?symbol=${encodeURIComponent(sym)}` : ""}`),
    add: (symbol: string, body: string, tags: string) =>
      http<{ id: number }>(`/notes`, {
        method: "POST",
        body: JSON.stringify({ symbol, body, tags }),
      }),
    update: (id: number, body: string, tags: string) =>
      http<{ ok: boolean }>(`/notes/${id}`, {
        method: "PUT",
        body: JSON.stringify({ body, tags }),
      }),
    remove: (id: number) =>
      http<{ deleted: number }>(`/notes/${id}`, { method: "DELETE" }),
  },

  earnings: {
    calendar: (days = 30) =>
      http<{ items: EarningsItem[]; window_days: number }>(`/earnings/calendar?days=${days}`),
  },

  notifications: {
    status: () => http<NotifierStatus>(`/notifications/status`),
    test: (message?: string) =>
      http<{ delivered: { telegram: boolean; desktop: boolean } }>(`/notifications/test`, {
        method: "POST",
        body: JSON.stringify({ message: message || "Test from terminal" }),
      }),
  },

  tearsheet: (sym: string) => {
    const url = `/api/fundamentals/${encodeURIComponent(sym)}/tearsheet.pdf`;
    window.open(url, "_blank");
  },

  supplyChain: {
    get: (sym: string) =>
      http<SupplyChainResponse>(`/supply-chain/${encodeURIComponent(sym)}`),
    graph: (sym: string, depth = 2) =>
      http<SupplyGraphResponse>(
        `/supply-chain/${encodeURIComponent(sym)}/graph?depth=${depth}`
      ),
    add: (
      customer: string,
      supplier: string,
      product: string,
      source_url = "",
      notes = ""
    ) =>
      http<{ id: number }>(`/supply-chain`, {
        method: "POST",
        body: JSON.stringify({ customer, supplier, product, source_url, notes }),
      }),
    remove: (id: number) =>
      http<{ deleted: number }>(`/supply-chain/${id}`, { method: "DELETE" }),
  },
};
