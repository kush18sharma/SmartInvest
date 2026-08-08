/**
 * Extension types + endpoints added in later iterations.
 * Keeps the original api.ts stable; merged into api.ext.* in components.
 */

// Shares api.ts's transport so both clients raise the same ApiError.
import { http } from "./api";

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
  /** Row id on the earnings list — what removal takes, not the ticker. */
  id: number;
  symbol: string;
  name: string | null;
  /** Full announcement instant, offset included. Null when only a day is known. */
  earnings_at: string | null;
  /** Date and time as the exchange sees them — already localised server-side. */
  local_date: string | null;
  local_time: string | null;
  tz_abbrev: string | null;
  /** True when Yahoo is projecting the date rather than reporting a confirmed one. */
  is_estimate: boolean;
  days_until: number | null;
  eps_estimate: number | null;
  revenue_estimate: number | null;
}

export interface EarningsCalendar {
  /** Reporting inside the window, soonest first. */
  items: EarningsItem[];
  /**
   * Tracked but not shown above: no published date, or further out than the
   * window. Listed so they can still be removed.
   */
  others: EarningsItem[];
  window_days: number;
  /** Everything on the list, so "none report soon" reads apart from "empty". */
  tracked: number;
  as_of: string;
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

// ---- Market boards ----
/** One row of a board. Every price field is nullable: a board is one batched
 *  upstream call, and a symbol Yahoo could not resolve still gets its row. */
export interface MarketRow {
  id: number;
  symbol: string;
  label: string;
  currency: string;
  last: number | null;
  previous_close: number | null;
  change: number | null;
  change_pct: number | null;
  high: number | null;
  low: number | null;
}

export interface MarketBlock {
  id: string;
  title: string;
  rows: MarketRow[];
}

export interface BoardResponse {
  blocks: MarketBlock[];
  as_of: string;
}

/** A block's membership without quotes — cheap enough to poll for the editor. */
export interface BlockItem {
  id: number;
  block: string;
  symbol: string;
  label: string;
}

export interface BlockDefinition {
  id: string;
  title: string;
  items: BlockItem[];
}

/**
 * Adding a pasted list is partial by nature: the ones already tracked are
 * reported rather than failing the whole paste.
 */
export interface BulkAddResult {
  added: BlockItem[];
  skipped: { symbol: string; reason: string }[];
}

export interface MoverRow {
  symbol: string;
  name: string;
  last: number;
  change: number | null;
  change_pct: number;
  volume: number | null;
  market_cap: number | null;
  currency: string;
  exchange: string;
}

export interface MoversResponse {
  index: string;
  region: string;
  gainers: MoverRow[];
  losers: MoverRow[];
}

/** An index the screener has a region and sanity floors for. */
export interface MoverCoverage {
  symbol: string;
  label: string;
  region: string;
}

// ---- Paper trading ----
export type PaperSide = "BUY" | "SELL";
/** MIS is intraday, CNC is delivery. The pair is held separately per symbol. */
export type PaperProduct = "MIS" | "CNC";
export type PaperOrderType = "MKT" | "LMT" | "SL" | "SLM";
export type PaperOrderStatus = "OPEN" | "FILLED" | "CANCELLED" | "REJECTED";
/** How a fill was priced. Delayed data, so the basis is worth surfacing. */
export type PaperFillBasis = "LAST" | "BAR_5M" | "TRIGGER";

export interface PaperCharges {
  brokerage: number;
  stt: number;
  exchange: number;
  sebi: number;
  stamp: number;
  gst: number;
  total: number;
  turnover: number;
  currency: string;
}

export interface PaperOrder {
  id: number;
  symbol: string;
  side: PaperSide;
  product: PaperProduct;
  order_type: PaperOrderType;
  quantity: number;
  limit_price: number | null;
  trigger_price: number | null;
  status: PaperOrderStatus;
  filled_qty: number;
  avg_fill_price: number | null;
  currency: string;
  reject_reason: string;
  placed_at: string;
  updated_at: string;
}

export interface PaperTrade {
  id: number;
  order_id: number;
  order_type: PaperOrderType;
  symbol: string;
  side: PaperSide;
  product: PaperProduct;
  quantity: number;
  price: number;
  fees: number;
  currency: string;
  /** The mirrored portfolio transaction, when the fill moved long exposure. */
  tx_id: number | null;
  fill_basis: PaperFillBasis;
  filled_at: string;
}

/** Quantity is signed: negative is an intraday short. */
export interface PaperPosition {
  symbol: string;
  product: PaperProduct;
  currency: string;
  quantity: number;
  avg_price: number | null;
  last_price: number | null;
  market_value: number | null;
  unrealized: number | null;
  unrealized_pct: number | null;
  realized: number;
  fees: number;
}

export interface PaperWallet {
  currency: string;
  starting_cash: number;
  cash: number;
  invested: number;
  market_value: number;
  unrealized: number;
  realized: number;
  fees: number;
  equity: number;
  pnl: number;
}

export interface PaperAccount {
  wallets: PaperWallet[];
  /** Seed balance per currency, for wallets that haven't been opened yet. */
  opening_balances: Record<string, number>;
  open_orders: number;
  as_of: string;
}

export interface PaperStatsBucket {
  realized: number;
  fees: number;
  gross_profit: number;
  gross_loss: number;
  best: number | null;
  worst: number | null;
  net_realized: number;
  profit_factor: number | null;
}

export interface PaperStats {
  trades: number;
  wins: number;
  losses: number;
  win_rate: number | null;
  by_currency: Record<string, PaperStatsBucket>;
}

export interface PaperOrderInput {
  symbol: string;
  side: PaperSide;
  product: PaperProduct;
  order_type: PaperOrderType;
  quantity: number;
  limit_price?: number | null;
  trigger_price?: number | null;
}

export interface PaperChargesInput {
  symbol: string;
  side: PaperSide;
  product: PaperProduct;
  price: number;
  quantity: number;
}

// ---- API extensions ----
export const apiExt = {
  peers: (sym: string, limit = 10) =>
    http<PeersResponse>(`/fundamentals/${encodeURIComponent(sym)}/peers?limit=${limit}`),
  historicalPE: (sym: string, years = 8) =>
    http<HistoricalPEResponse>(`/fundamentals/${encodeURIComponent(sym)}/historical-pe?years=${years}`),

  // Pulls 1D-change for a list of tickers. The backend caps a batch at 50 and
  // returns null for any symbol it can't resolve; chunking is handled here so
  // callers can pass an arbitrarily long list.
  batchQuotes: async (symbols: string[]): Promise<BatchQuoteMap> => {
    const unique = [
      ...new Set(symbols.map((s) => s.trim().toUpperCase()).filter(Boolean)),
    ];
    if (unique.length === 0) return {};

    const chunks: string[][] = [];
    for (let i = 0; i < unique.length; i += 50) chunks.push(unique.slice(i, i + 50));

    const results = await Promise.all(
      chunks.map((chunk) =>
        http<BatchQuoteMap>(`/quote/batch?symbols=${encodeURIComponent(chunk.join(","))}`)
      )
    );
    return Object.assign({}, ...results) as BatchQuoteMap;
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
      http<EarningsCalendar>(`/earnings/calendar?days=${days}`),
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

  markets: {
    // `blocks` is a comma-separated list; omitting it returns every board.
    board: (blocks?: string[]) =>
      http<BoardResponse>(
        `/markets/board${blocks?.length ? `?blocks=${encodeURIComponent(blocks.join(","))}` : ""}`
      ),
    blocks: (blocks?: string[]) =>
      http<{ blocks: BlockDefinition[] }>(
        `/markets/blocks${blocks?.length ? `?blocks=${encodeURIComponent(blocks.join(","))}` : ""}`
      ),
    addSymbol: (block: string, symbol: string, label = "") =>
      http<BlockItem>(`/markets/blocks/${encodeURIComponent(block)}`, {
        method: "POST",
        body: JSON.stringify({ symbol, label }),
      }),
    addSymbols: (block: string, symbols: string) =>
      http<BulkAddResult>(`/markets/blocks/${encodeURIComponent(block)}/bulk`, {
        method: "POST",
        body: JSON.stringify({ symbols }),
      }),
    removeSymbol: (block: string, itemId: number) =>
      http<{ deleted: number }>(
        `/markets/blocks/${encodeURIComponent(block)}/${itemId}`,
        { method: "DELETE" }
      ),
    movers: (index: string, limit = 10) =>
      http<MoversResponse>(
        `/markets/movers?index=${encodeURIComponent(index)}&limit=${limit}`
      ),
    moverCoverage: () =>
      http<{ indices: MoverCoverage[] }>(`/markets/movers/coverage`),
  },

  paper: {
    account: () => http<PaperAccount>(`/paper/account`),
    positions: () => http<{ positions: PaperPosition[] }>(`/paper/positions`),
    orders: (status?: PaperOrderStatus) =>
      http<{ orders: PaperOrder[] }>(
        `/paper/orders${status ? `?status=${status}` : ""}`
      ),
    place: (order: PaperOrderInput) =>
      http<PaperOrder>(`/paper/orders`, {
        method: "POST",
        body: JSON.stringify(order),
      }),
    cancel: (id: number) =>
      http<PaperOrder>(`/paper/orders/${id}`, { method: "DELETE" }),
    // Runs the resting-order pass on demand. The scheduler does the same thing
    // every two minutes; this is what makes the screen feel live.
    evaluate: () =>
      http<{ checked: number; filled: PaperTrade[] }>(`/paper/orders/evaluate`, {
        method: "POST",
      }),
    squareOff: (product?: PaperProduct) =>
      http<{ squared_off: number; orders: PaperOrder[] }>(
        `/paper/positions/square-off`,
        { method: "POST", body: JSON.stringify({ product: product ?? null }) }
      ),
    trades: (limit = 200) =>
      http<{ trades: PaperTrade[] }>(`/paper/trades?limit=${limit}`),
    stats: () => http<PaperStats>(`/paper/stats`),
    charges: (input: PaperChargesInput) =>
      http<PaperCharges>(`/paper/charges`, {
        method: "POST",
        body: JSON.stringify(input),
      }),
    reset: () =>
      http<{ reset: boolean; transactions_removed: number }>(`/paper/reset`, {
        method: "POST",
      }),
  },
};
