/**
 * TanStack Query hooks over the api clients.
 *
 * Every panel read goes through here. Panels used to each run their own
 * useEffect + fetch, so two panels showing the same ticker made two requests
 * and nothing was shared; with docking, several panels are mounted at once and
 * that multiplies. Routing through a single query cache dedupes identical keys
 * and lets a panel remount without refetching.
 *
 * staleTime mirrors the backend TTL for each data class. There is no point
 * refetching ratios every minute when the server will serve the same cached
 * row for 24 hours.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api, type Filter } from "./api";
import { apiExt } from "./api-ext";

// ---- staleTime tiers, in ms ----
export const STALE = {
  /** Prices move; the backend caches quotes for 15 minutes but we want fresher. */
  quote: 60_000,
  /** Daily bars only change after the close. */
  history: 6 * 60 * 60 * 1000,
  /** Statements and ratios are quarterly data behind a 24h server cache. */
  fundamentals: 24 * 60 * 60 * 1000,
  news: 15 * 60 * 1000,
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

export function useAddToWatchlist() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ symbol, note = "" }: { symbol: string; note?: string }) =>
      api.watchlist.add(symbol, note),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.watchlist() }),
  });
}

export function useRemoveFromWatchlist() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api.watchlist.remove(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.watchlist() }),
  });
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

export function useMarketNews(region = "US", limit = 20, opts: Opts = {}) {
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
