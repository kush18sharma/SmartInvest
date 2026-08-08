/**
 * TanStack Query hooks over the api clients.
 *
 * Every panel read goes through here. Panels used to each run their own
 * useEffect + fetch, so the four panels of the Research screen showing the same
 * ticker made four requests and nothing was shared. Routing through a single
 * query cache dedupes identical keys and lets a screen you tab back to render
 * from cache instead of refetching.
 *
 * staleTime mirrors the backend TTL for each data class. There is no point
 * refetching ratios every minute when the server will serve the same cached
 * row for 24 hours.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api, type Filter, type NewsRegion } from "./api";
import {
  apiExt,
  type PaperChargesInput,
  type PaperOrderInput,
  type PaperOrderStatus,
  type PaperProduct,
} from "./api-ext";

// ---- staleTime tiers, in ms ----
export const STALE = {
  /** Prices move; the backend caches quotes for 15 minutes but we want fresher. */
  quote: 60_000,
  /** Daily bars only change after the close. */
  history: 6 * 60 * 60 * 1000,
  /** Statements and ratios are quarterly data behind a 24h server cache. */
  fundamentals: 24 * 60 * 60 * 1000,
  news: 15 * 60 * 1000,
  /** Boards are one batched upstream call behind a 60s server cache. */
  board: 60_000,
  /** The screener is slower and noisier than a quote; it does not need to be fresh. */
  movers: 5 * 60 * 1000,
  /** Locally-owned rows: cheap to read, and mutations invalidate them anyway. */
  local: 30_000,
} as const;

/**
 * Query keys. Centralised so invalidation after a mutation cannot drift from
 * the key a hook actually registered under.
 */
export const keys = {
  quote: (sym: string) => ["quote", sym] as const,
  history: (sym: string, period: string, interval: string) =>
    ["history", sym, period, interval] as const,
  search: (q: string, limit: number) => ["search", q, limit] as const,
  batchQuotes: (symbols: string[]) => ["batchQuotes", [...symbols].sort().join(",")] as const,

  watchlist: () => ["watchlist"] as const,

  ratios: (sym: string) => ["ratios", sym] as const,
  statements: (sym: string) => ["statements", sym] as const,
  quality: (sym: string) => ["quality", sym] as const,
  valuation: (sym: string, g: number, d: number, t: number) =>
    ["valuation", sym, g, d, t] as const,
  peers: (sym: string, limit: number) => ["peers", sym, limit] as const,
  historicalPE: (sym: string, years: number) => ["historicalPE", sym, years] as const,

  marketNews: (region: string, limit: number) => ["news", "market", region, limit] as const,
  tickerNews: (sym: string, limit: number) => ["news", "ticker", sym, limit] as const,

  positions: () => ["portfolio", "positions"] as const,
  summary: () => ["portfolio", "summary"] as const,
  transactions: () => ["portfolio", "transactions"] as const,
  allocation: () => ["portfolio", "allocation"] as const,
  realized: () => ["portfolio", "realized"] as const,
  xirr: () => ["portfolio", "xirr"] as const,
  performance: () => ["portfolio", "performance"] as const,
  /** Everything under /portfolio — used to invalidate after any tx change. */
  portfolioRoot: () => ["portfolio"] as const,

  savedScreens: () => ["screener", "saved"] as const,
  prebuiltScreens: () => ["screener", "prebuilt"] as const,

  alerts: (activeOnly: boolean) => ["alerts", activeOnly] as const,
  notifierStatus: () => ["notifications", "status"] as const,

  notes: (sym?: string) => ["notes", sym ?? "__all__"] as const,
  earnings: (days: number) => ["earnings", days] as const,

  supplyChain: (sym: string) => ["supplyChain", sym] as const,
  supplyGraph: (sym: string, depth: number) => ["supplyGraph", sym, depth] as const,

  paperAccount: () => ["paper", "account"] as const,
  paperPositions: () => ["paper", "positions"] as const,
  paperOrders: (status?: string) => ["paper", "orders", status ?? "__all__"] as const,
  paperTrades: (limit: number) => ["paper", "trades", limit] as const,
  paperStats: () => ["paper", "stats"] as const,
  paperCharges: (i: PaperChargesInput) =>
    ["paper", "charges", i.symbol, i.side, i.product, i.price, i.quantity] as const,
  /** Everything the broker owns — invalidated after any order action. */
  paperRoot: () => ["paper"] as const,

  board: (blocks: string[]) => ["markets", "board", blocks.join(",")] as const,
  blocks: (blocks: string[]) => ["markets", "blocks", blocks.join(",")] as const,
  movers: (index: string, limit: number) => ["markets", "movers", index, limit] as const,
  moverCoverage: () => ["markets", "movers", "coverage"] as const,
};

/**
 * Options every hook accepts, so callers can disable a query or poll it.
 *
 * Spelled out rather than derived from UseQueryOptions: that type is generic
 * over the query's data and key, and picking from its unparameterised form
 * collapses those to `unknown` and breaks inference at every call site.
 */
interface Opts {
  enabled?: boolean;
  refetchInterval?: number | false;
  refetchOnWindowFocus?: boolean;
  staleTime?: number;
}

// ---- quotes -----------------------------------------------------------------

export function useQuote(symbol: string, opts: Opts = {}) {
  return useQuery({
    queryKey: keys.quote(symbol),
    queryFn: () => api.quote(symbol),
    staleTime: STALE.quote,
    enabled: !!symbol,
    ...opts,
  });
}

export function useHistory(
  symbol: string,
  period = "1y",
  interval = "1d",
  opts: Opts = {}
) {
  return useQuery({
    queryKey: keys.history(symbol, period, interval),
    queryFn: () => api.history(symbol, period, interval),
    // Intraday bars go stale within the session; daily bars do not.
    staleTime: interval.endsWith("m") || interval === "1h" ? STALE.quote : STALE.history,
    enabled: !!symbol,
    ...opts,
  });
}

export function useSearch(query: string, limit = 10, opts: Opts = {}) {
  return useQuery({
    queryKey: keys.search(query, limit),
    queryFn: () => api.search(query, limit),
    staleTime: STALE.news,
    enabled: query.trim().length > 0,
    ...opts,
  });
}

export function useBatchQuotes(symbols: string[], opts: Opts = {}) {
  return useQuery({
    queryKey: keys.batchQuotes(symbols),
    queryFn: () => apiExt.batchQuotes(symbols),
    staleTime: STALE.quote,
    enabled: symbols.length > 0,
    ...opts,
  });
}

// ---- watchlist --------------------------------------------------------------

export function useWatchlist(opts: Opts = {}) {
  return useQuery({
    queryKey: keys.watchlist(),
    queryFn: () => api.watchlist.list(),
    // Rows embed a live quote per symbol, so this is a price read too.
    staleTime: STALE.quote,
    refetchInterval: 60_000,
    ...opts,
  });
}

/**
 * Home shows this same list as a quote board, so both keys go on a write. See
 * `useBlockMutation` for the other direction.
 */
function useWatchlistMutation<TArgs, TResult>(fn: (args: TArgs) => Promise<TResult>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: keys.watchlist() });
      qc.invalidateQueries({ queryKey: ["markets"] });
    },
  });
}

export function useAddToWatchlist() {
  return useWatchlistMutation(({ symbol, note = "" }: { symbol: string; note?: string }) =>
    api.watchlist.add(symbol, note)
  );
}

export function useRemoveFromWatchlist() {
  return useWatchlistMutation((id: number) => api.watchlist.remove(id));
}

// ---- fundamentals -----------------------------------------------------------

export function useRatios(symbol: string, opts: Opts = {}) {
  return useQuery({
    queryKey: keys.ratios(symbol),
    queryFn: () => api.fundamentals.ratios(symbol),
    staleTime: STALE.fundamentals,
    enabled: !!symbol,
    ...opts,
  });
}

export function useStatements(symbol: string, opts: Opts = {}) {
  return useQuery({
    queryKey: keys.statements(symbol),
    queryFn: () => api.fundamentals.statements(symbol),
    staleTime: STALE.fundamentals,
    enabled: !!symbol,
    ...opts,
  });
}

export function useQuality(symbol: string, opts: Opts = {}) {
  return useQuery({
    queryKey: keys.quality(symbol),
    queryFn: () => api.fundamentals.quality(symbol),
    staleTime: STALE.fundamentals,
    enabled: !!symbol,
    ...opts,
  });
}

export function useValuation(
  symbol: string,
  growth = 0.08,
  discount = 0.1,
  terminal = 0.03,
  opts: Opts = {}
) {
  return useQuery({
    queryKey: keys.valuation(symbol, growth, discount, terminal),
    queryFn: () => api.fundamentals.valuation(symbol, growth, discount, terminal),
    staleTime: STALE.fundamentals,
    enabled: !!symbol,
    ...opts,
  });
}

export function usePeers(symbol: string, limit = 10, opts: Opts = {}) {
  return useQuery({
    queryKey: keys.peers(symbol, limit),
    queryFn: () => apiExt.peers(symbol, limit),
    staleTime: STALE.fundamentals,
    enabled: !!symbol,
    ...opts,
  });
}

export function useHistoricalPE(symbol: string, years = 8, opts: Opts = {}) {
  return useQuery({
    queryKey: keys.historicalPE(symbol, years),
    queryFn: () => apiExt.historicalPE(symbol, years),
    staleTime: STALE.fundamentals,
    enabled: !!symbol,
    ...opts,
  });
}

// ---- news -------------------------------------------------------------------

export function useMarketNews(region: NewsRegion = "US", limit = 20, opts: Opts = {}) {
  return useQuery({
    queryKey: keys.marketNews(region, limit),
    queryFn: () => api.news.market(region, limit),
    staleTime: STALE.news,
    ...opts,
  });
}

export function useTickerNews(symbol: string, limit = 20, opts: Opts = {}) {
  return useQuery({
    queryKey: keys.tickerNews(symbol, limit),
    queryFn: () => api.news.ticker(symbol, limit),
    staleTime: STALE.news,
    enabled: !!symbol,
    ...opts,
  });
}

// ---- portfolio --------------------------------------------------------------

export function usePositions(opts: Opts = {}) {
  return useQuery({
    queryKey: keys.positions(),
    queryFn: () => api.portfolio.positions(),
    staleTime: STALE.quote,
    ...opts,
  });
}

export function usePortfolioSummary(opts: Opts = {}) {
  return useQuery({
    queryKey: keys.summary(),
    queryFn: () => api.portfolio.summary(),
    staleTime: STALE.quote,
    ...opts,
  });
}

export function useTransactions(opts: Opts = {}) {
  return useQuery({
    queryKey: keys.transactions(),
    queryFn: () => api.portfolio.listTx(),
    staleTime: STALE.local,
    ...opts,
  });
}

export function useAllocation(opts: Opts = {}) {
  return useQuery({
    queryKey: keys.allocation(),
    queryFn: () => api.portfolio.allocation(),
    staleTime: STALE.quote,
    ...opts,
  });
}

export function useRealizedGains(opts: Opts = {}) {
  return useQuery({
    queryKey: keys.realized(),
    queryFn: () => api.portfolio.realized(),
    staleTime: STALE.local,
    ...opts,
  });
}

export function useXirr(opts: Opts = {}) {
  return useQuery({
    queryKey: keys.xirr(),
    queryFn: () => api.portfolio.xirr(),
    staleTime: STALE.local,
    ...opts,
  });
}

export function usePerformance(opts: Opts = {}) {
  return useQuery({
    queryKey: keys.performance(),
    queryFn: () => api.portfolio.performance(),
    staleTime: STALE.history,
    ...opts,
  });
}

/**
 * Any transaction change invalidates every derived portfolio view — positions,
 * summary, allocation, realized gains, XIRR and performance are all recomputed
 * from the same rows, so invalidating the shared prefix is both correct and
 * simpler than listing them.
 */
function useTransactionMutation<TArgs, TResult>(fn: (args: TArgs) => Promise<TResult>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.portfolioRoot() }),
  });
}

export function useAddTransaction() {
  return useTransactionMutation(api.portfolio.addTx);
}

export function useDeleteTransaction() {
  return useTransactionMutation(api.portfolio.deleteTx);
}

export function useImportTransactionsCsv() {
  return useTransactionMutation(api.portfolio.importCsv);
}

// ---- screener ---------------------------------------------------------------

export function useSavedScreens(opts: Opts = {}) {
  return useQuery({
    queryKey: keys.savedScreens(),
    queryFn: () => api.screener.saved(),
    staleTime: STALE.local,
    ...opts,
  });
}

export function usePrebuiltScreens(opts: Opts = {}) {
  return useQuery({
    queryKey: keys.prebuiltScreens(),
    queryFn: () => api.screener.prebuilt(),
    // Static server-side definitions; they never change at runtime.
    staleTime: Infinity,
    ...opts,
  });
}

export function useSaveScreen() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      name,
      filters,
      universe = "ALL",
    }: {
      name: string;
      filters: Filter[];
      universe?: string;
    }) => api.screener.save(name, filters, universe),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.savedScreens() }),
  });
}

export function useDeleteScreen() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api.screener.delete(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.savedScreens() }),
  });
}

/**
 * The screener runs on demand from a filter form rather than on mount, and it
 * is a POST, so it is a mutation rather than a query.
 */
export function useRunScreener() {
  return useMutation({
    mutationFn: ({
      filters,
      universe = "ALL",
      limit = 100,
      sortBy = null,
      sortDir = "desc",
    }: {
      filters: Filter[];
      universe?: string;
      limit?: number;
      sortBy?: string | null;
      sortDir?: "asc" | "desc";
    }) => api.screener.run(filters, universe, limit, sortBy, sortDir),
  });
}

// ---- alerts -----------------------------------------------------------------

export function useAlerts(activeOnly = false, opts: Opts = {}) {
  return useQuery({
    queryKey: keys.alerts(activeOnly),
    queryFn: () => api.alerts.list(activeOnly),
    staleTime: STALE.local,
    ...opts,
  });
}

export function useAddAlert() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (a: {
      symbol: string;
      metric: string;
      operator: string;
      threshold: number;
    }) => api.alerts.add(a.symbol, a.metric, a.operator, a.threshold),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["alerts"] }),
  });
}

export function useDeleteAlert() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api.alerts.delete(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["alerts"] }),
  });
}

export function useEvaluateAlerts() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.alerts.evaluate(),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["alerts"] }),
  });
}

export function useNotifierStatus(opts: Opts = {}) {
  return useQuery({
    queryKey: keys.notifierStatus(),
    queryFn: () => apiExt.notifications.status(),
    staleTime: Infinity,
    ...opts,
  });
}

// ---- notes ------------------------------------------------------------------

export function useNotes(symbol?: string, opts: Opts = {}) {
  return useQuery({
    queryKey: keys.notes(symbol),
    queryFn: () => apiExt.notes.list(symbol),
    staleTime: STALE.local,
    ...opts,
  });
}

function useNotesMutation<TArgs, TResult>(fn: (args: TArgs) => Promise<TResult>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["notes"] }),
  });
}

export function useAddNote() {
  return useNotesMutation((a: { symbol: string; body: string; tags: string }) =>
    apiExt.notes.add(a.symbol, a.body, a.tags)
  );
}

export function useUpdateNote() {
  return useNotesMutation((a: { id: number; body: string; tags: string }) =>
    apiExt.notes.update(a.id, a.body, a.tags)
  );
}

export function useDeleteNote() {
  return useNotesMutation((id: number) => apiExt.notes.remove(id));
}

// ---- earnings ---------------------------------------------------------------

export function useEarningsCalendar(days = 30, opts: Opts = {}) {
  return useQuery({
    queryKey: keys.earnings(days),
    queryFn: () => apiExt.earnings.calendar(days),
    staleTime: STALE.fundamentals,
    ...opts,
  });
}

// ---- supply chain -----------------------------------------------------------

export function useSupplyChain(symbol: string, opts: Opts = {}) {
  return useQuery({
    queryKey: keys.supplyChain(symbol),
    queryFn: () => apiExt.supplyChain.get(symbol),
    staleTime: STALE.local,
    enabled: !!symbol,
    ...opts,
  });
}

export function useSupplyGraph(symbol: string, depth = 2, opts: Opts = {}) {
  return useQuery({
    queryKey: keys.supplyGraph(symbol, depth),
    queryFn: () => apiExt.supplyChain.graph(symbol, depth),
    staleTime: STALE.local,
    enabled: !!symbol,
    ...opts,
  });
}

/** Links are user-curated, so a write invalidates both the list and the graph. */
function useSupplyChainMutation<TArgs, TResult>(fn: (args: TArgs) => Promise<TResult>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["supplyChain"] });
      qc.invalidateQueries({ queryKey: ["supplyGraph"] });
    },
  });
}

export function useAddSupplyLink() {
  return useSupplyChainMutation(
    (a: {
      customer: string;
      supplier: string;
      product: string;
      source_url?: string;
      notes?: string;
    }) => apiExt.supplyChain.add(a.customer, a.supplier, a.product, a.source_url, a.notes)
  );
}

export function useRemoveSupplyLink() {
  return useSupplyChainMutation((id: number) => apiExt.supplyChain.remove(id));
}

// ---- markets ----------------------------------------------------------------

/**
 * A whole screen's worth of quotes in one request. Home and Markets ask for
 * different block sets, so the key carries the set — two screens open at once
 * stay two cache entries rather than fighting over one.
 */
export function useMarketBoard(blocks: string[] = [], opts: Opts = {}) {
  return useQuery({
    queryKey: keys.board(blocks),
    queryFn: () => apiExt.markets.board(blocks),
    staleTime: STALE.board,
    ...opts,
  });
}

/**
 * The blocks the ticker strip and Home's board widgets both live off.
 *
 * They ask for the set, not for the block they happen to show, because the key
 * is the set: asking separately would poll the same symbols twice. Both boards
 * can be off the canvas and the strip still pays for the request, so a widget
 * that comes back finds it already cached.
 */
export const SHARED_BLOCKS = ["indices", "watchlist"];

export function useSharedBoard(opts: Opts = {}) {
  return useMarketBoard(SHARED_BLOCKS, opts);
}

export function useMarketBlocks(blocks: string[] = [], opts: Opts = {}) {
  return useQuery({
    queryKey: keys.blocks(blocks),
    queryFn: () => apiExt.markets.blocks(blocks),
    staleTime: STALE.local,
    ...opts,
  });
}

export function useMovers(index: string, limit = 10, opts: Opts = {}) {
  return useQuery({
    queryKey: keys.movers(index, limit),
    queryFn: () => apiExt.markets.movers(index, limit),
    staleTime: STALE.movers,
    enabled: !!index,
    ...opts,
  });
}

/** Which indices the movers screener can serve. Fixed server-side. */
export function useMoverCoverage(opts: Opts = {}) {
  return useQuery({
    queryKey: keys.moverCoverage(),
    queryFn: () => apiExt.markets.moverCoverage(),
    staleTime: Infinity,
    ...opts,
  });
}

/**
 * Editing a block changes which symbols every board contains, and boards are
 * keyed by block set, so a write invalidates the whole markets subtree rather
 * than trying to work out which keys happen to include this block.
 *
 * Two blocks are read through keys of their own as well, so those go too: the
 * watchlist is the list the Research panel shows — otherwise a symbol added on
 * Home would be missing from Research until its next poll — and the earnings
 * block is what the results calendar covers.
 */
function useBlockMutation<TArgs, TResult>(fn: (args: TArgs) => Promise<TResult>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["markets"] });
      qc.invalidateQueries({ queryKey: keys.watchlist() });
      qc.invalidateQueries({ queryKey: ["earnings"] });
    },
  });
}

export function useAddBlockSymbol() {
  return useBlockMutation((a: { block: string; symbol: string; label?: string }) =>
    apiExt.markets.addSymbol(a.block, a.symbol, a.label ?? "")
  );
}

/** One or more symbols in a single request — the board's add box takes a list. */
export function useAddBlockSymbols() {
  return useBlockMutation((a: { block: string; symbols: string }) =>
    apiExt.markets.addSymbols(a.block, a.symbols)
  );
}

export function useRemoveBlockSymbol() {
  return useBlockMutation((a: { block: string; itemId: number }) =>
    apiExt.markets.removeSymbol(a.block, a.itemId)
  );
}

// ---- paper trading ----------------------------------------------------------

export function usePaperAccount(opts: Opts = {}) {
  return useQuery({
    queryKey: keys.paperAccount(),
    queryFn: () => apiExt.paper.account(),
    staleTime: STALE.quote,
    ...opts,
  });
}

export function usePaperPositions(opts: Opts = {}) {
  return useQuery({
    queryKey: keys.paperPositions(),
    queryFn: () => apiExt.paper.positions(),
    // Every row is marked to a live quote, so this is a price read.
    staleTime: STALE.quote,
    ...opts,
  });
}

export function usePaperOrders(status?: PaperOrderStatus, opts: Opts = {}) {
  return useQuery({
    queryKey: keys.paperOrders(status),
    queryFn: () => apiExt.paper.orders(status),
    staleTime: STALE.local,
    ...opts,
  });
}

export function usePaperTrades(limit = 200, opts: Opts = {}) {
  return useQuery({
    queryKey: keys.paperTrades(limit),
    queryFn: () => apiExt.paper.trades(limit),
    staleTime: STALE.local,
    ...opts,
  });
}

export function usePaperStats(opts: Opts = {}) {
  return useQuery({
    queryKey: keys.paperStats(),
    queryFn: () => apiExt.paper.stats(),
    staleTime: STALE.local,
    ...opts,
  });
}

/**
 * Charges for an order that has not been placed. A pure server-side function
 * of its inputs, so it caches forever and the order form can call it on every
 * keystroke without generating traffic.
 */
export function usePaperCharges(input: PaperChargesInput, opts: Opts = {}) {
  return useQuery({
    queryKey: keys.paperCharges(input),
    queryFn: () => apiExt.paper.charges(input),
    staleTime: Infinity,
    enabled: !!input.symbol && input.price > 0 && input.quantity > 0,
    ...opts,
  });
}

/**
 * Anything that can move an order also moves cash and positions, and a fill
 * writes a mirrored transaction — so both trees are invalidated. Listing the
 * two roots is cheaper than reasoning about which of the seven paper keys a
 * given action touched.
 */
function usePaperMutation<TArgs, TResult>(fn: (args: TArgs) => Promise<TResult>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: keys.paperRoot() });
      qc.invalidateQueries({ queryKey: keys.portfolioRoot() });
    },
  });
}

export function usePlaceOrder() {
  return usePaperMutation((order: PaperOrderInput) => apiExt.paper.place(order));
}

export function useCancelOrder() {
  return usePaperMutation((id: number) => apiExt.paper.cancel(id));
}

export function useSquareOff() {
  return usePaperMutation((product?: PaperProduct) =>
    apiExt.paper.squareOff(product)
  );
}

export function useEvaluateOrders() {
  return usePaperMutation(() => apiExt.paper.evaluate());
}

export function useResetPaperAccount() {
  return usePaperMutation(() => apiExt.paper.reset());
}
