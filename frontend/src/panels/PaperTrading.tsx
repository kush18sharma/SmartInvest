import { useEffect, useRef, useState } from "react";

import { Chart } from "./Chart";
import { Watchlist } from "./Watchlist";
import { colorClass, fmtMoney, fmtNum, fmtPct } from "../lib/format";
import type {
  PaperOrder,
  PaperOrderType,
  PaperPosition,
  PaperProduct,
  PaperSide,
} from "../lib/api-ext";
import {
  useCancelOrder,
  useEvaluateOrders,
  usePaperAccount,
  usePaperCharges,
  usePaperOrders,
  usePaperPositions,
  usePaperStats,
  usePaperTrades,
  usePlaceOrder,
  useQuote,
  useResetPaperAccount,
  useSquareOff,
} from "../lib/queries";

const TABS = ["positions", "orders", "trades", "funds", "stats"] as const;
type Tab = (typeof TABS)[number];

const ORDER_TYPES: { id: PaperOrderType; label: string }[] = [
  { id: "MKT", label: "MKT" },
  { id: "LMT", label: "LMT" },
  { id: "SL", label: "SL" },
  { id: "SLM", label: "SL-M" },
];

const FILL_BASIS_LABEL: Record<string, string> = {
  LAST: "last price",
  BAR_5M: "5m bar",
  TRIGGER: "trigger",
};

interface Props {
  symbol: string;
  onSelect: (sym: string) => void;
}

/**
 * A simulated broker on delayed data.
 *
 * The one thing this screen must never do is imply more precision than Yahoo
 * gives it: quotes are ~15 minutes behind, there is no depth to show, and a
 * resting order is matched against 5-minute bars rather than ticks. Hence the
 * banner, and the basis column on every fill.
 */
export function PaperTrading({ symbol, onSelect }: Props) {
  const [tab, setTab] = useState<Tab>("positions");

  const account = usePaperAccount({ refetchInterval: 60_000 });
  const positions = usePaperPositions({ refetchInterval: 60_000 });
  const squareOff = useSquareOff();
  const evaluate = useEvaluateOrders();

  const wallets = account.data?.wallets ?? [];
  const openOrders = account.data?.open_orders ?? 0;

  // Run the fill engine while the screen is open. The scheduler already does
  // this every two minutes; this is what makes a resting order fill while you
  // are watching it rather than a minute after you look away.
  const runEvaluate = useRef(evaluate.mutate);
  runEvaluate.current = evaluate.mutate;
  useEffect(() => {
    if (!openOrders) return;
    const id = setInterval(() => runEvaluate.current(undefined), 60_000);
    return () => clearInterval(id);
  }, [openOrders]);

  const rows = positions.data?.positions ?? [];
  const hasOpen = rows.some((p) => Math.abs(p.quantity) > 1e-9);

  return (
    // Same two-layout tree as Research: a scrolling flex column that becomes a
    // 12-column grid at xl. min-w-0 everywhere because the chart sizes itself
    // from clientWidth and will otherwise push its own track wider than 1fr.
    <div className="h-full flex flex-col xl:grid xl:grid-cols-12 gap-1 p-1 overflow-y-auto xl:overflow-hidden">
      {/* Last in the stacked layout: below xl the watchlist is the one part of
          this screen you can reach from anywhere else, so it must not sit
          between the chart and the ticket you came here to use. */}
      <aside className="order-last h-56 shrink-0 xl:order-none xl:h-full xl:col-span-2 min-w-0 overflow-hidden">
        <Watchlist activeSymbol={symbol} onSelect={onSelect} />
      </aside>

      {/* Shorter stacked rows than Research uses, so the top of the ticket is
          on screen at 1024 rather than a full panel below the fold. The tab
          panel scrolls internally, so it loses nothing by being shorter. */}
      <section className="shrink-0 xl:col-span-7 xl:h-full grid gap-1 grid-rows-[360px_360px] xl:grid-rows-[3fr_2fr] min-h-0 min-w-0">
        <Chart symbol={symbol} />
        <div className="panel h-full flex flex-col min-h-0">
          <div className="panel-header">
            <div className="flex flex-wrap gap-0 min-w-0">
              {TABS.map((t) => (
                <div
                  key={t}
                  onClick={() => setTab(t)}
                  className={`tab ${tab === t ? "tab-active" : ""}`}
                >
                  {t}
                </div>
              ))}
            </div>
            <div className="flex items-center gap-3 min-w-0">
              <PnlSummary wallets={wallets} />
              <button
                onClick={() => squareOff.mutate(undefined)}
                disabled={!hasOpen || squareOff.isPending}
                className="btn-amber disabled:opacity-30"
                title="Close every open position at the last price"
              >
                Square off all
              </button>
            </div>
          </div>
          <div className="flex-1 overflow-auto min-h-0">
            {tab === "positions" && (
              <Positions rows={rows} onSelect={onSelect} error={positions.error} />
            )}
            {tab === "orders" && <Orders onSelect={onSelect} />}
            {tab === "trades" && <Trades onSelect={onSelect} />}
            {tab === "funds" && <Funds />}
            {tab === "stats" && <Stats />}
          </div>
        </div>
      </section>

      <aside className="shrink-0 xl:col-span-3 xl:h-full min-h-0 min-w-0">
        <OrderTicket symbol={symbol} />
      </aside>
    </div>
  );
}

function PnlSummary({ wallets }: { wallets: { currency: string; pnl: number }[] }) {
  if (wallets.length === 0) return null;
  return (
    <div className="flex items-center gap-2 text-xs num">
      {wallets.map((w) => (
        <span key={w.currency} className={colorClass(w.pnl)}>
          {w.currency} {fmtNum(w.pnl)}
        </span>
      ))}
    </div>
  );
}

// ---- Order entry ------------------------------------------------------------

function OrderTicket({ symbol }: { symbol: string }) {
  const [side, setSide] = useState<PaperSide>("BUY");
  const [product, setProduct] = useState<PaperProduct>("MIS");
  const [orderType, setOrderType] = useState<PaperOrderType>("MKT");
  const [quantity, setQuantity] = useState("1");
  const [limitPrice, setLimitPrice] = useState("");
  const [triggerPrice, setTriggerPrice] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [placed, setPlaced] = useState<PaperOrder | null>(null);

  const quote = useQuote(symbol);
  const account = usePaperAccount();
  const place = usePlaceOrder();

  const last = quote.data?.last ?? null;
  const currency = quote.data?.currency ?? "USD";
  const wallet = account.data?.wallets.find((w) => w.currency === currency);
  // Before the first fill in a currency there is no wallet row yet, but there
  // is money — the balance it will open at.
  const available =
    wallet?.cash ?? account.data?.opening_balances[currency] ?? null;

  const qty = parseFloat(quantity) || 0;
  const limit = parseFloat(limitPrice) || 0;
  const trigger = parseFloat(triggerPrice) || 0;
  // What the order would price at: its own limit, its trigger, or the tape.
  const basisPrice =
    orderType === "MKT" ? last ?? 0 : orderType === "SLM" ? trigger : limit;

  // Debounced so typing "1000" costs one estimate rather than four, and so the
  // three summary lines below always agree with each other.
  const estQty = useDebounced(qty);
  const estPrice = useDebounced(basisPrice);
  const charges = usePaperCharges({
    symbol,
    side,
    product,
    price: estPrice,
    quantity: estQty,
  });
  const fees = charges.data?.total ?? 0;
  const value = estPrice * estQty;
  const required = side === "BUY" ? value + fees : value - fees;

  const needsLimit = orderType === "LMT" || orderType === "SL";
  const needsTrigger = orderType === "SL" || orderType === "SLM";
  const ready = qty > 0 && basisPrice > 0 && !place.isPending;

  async function submit() {
    setErr(null);
    setPlaced(null);
    try {
      const order = await place.mutateAsync({
        symbol,
        side,
        product,
        order_type: orderType,
        quantity: qty,
        limit_price: needsLimit ? limit : null,
        trigger_price: needsTrigger ? trigger : null,
      });
      setPlaced(order);
      if (order.status === "REJECTED") setErr(order.reject_reason);
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  return (
    <div className="panel h-full flex flex-col min-h-0">
      <div className="panel-header">
        {/* The company, not just the ticker: this is the last thing you read
            before committing to an order. `flex-1` so a long name shrinks and
            clips rather than pushing the price onto a second line — the header
            wraps before it shrinks unless the basis is zero. */}
        <span className="flex-1 min-w-0 truncate" title={quote.data?.name ?? symbol}>
          Order · {symbol}
          {quote.data?.name && (
            <span className="text-terminal-dim normal-case">
              {" "}
              {quote.data.name}
            </span>
          )}
        </span>
        <span className="num text-terminal-text shrink-0">
          {last !== null ? fmtNum(last) : "—"}
        </span>
      </div>

      <div className="flex-1 overflow-y-auto p-2 text-xs space-y-2">
        <div className="grid grid-cols-2 gap-1">
          <button
            onClick={() => setSide("BUY")}
            className={`btn ${side === "BUY" ? "!bg-terminal-green !text-black !border-terminal-green" : ""}`}
          >
            Buy
          </button>
          <button
            onClick={() => setSide("SELL")}
            className={`btn ${side === "SELL" ? "!bg-terminal-red !text-black !border-terminal-red" : ""}`}
          >
            Sell
          </button>
        </div>

        <Segment
          label="Product"
          options={[
            { id: "MIS", label: "Intraday · MIS" },
            { id: "CNC", label: "Delivery · CNC" },
          ]}
          value={product}
          onChange={(v) => setProduct(v as PaperProduct)}
        />

        <Segment
          label="Type"
          options={ORDER_TYPES}
          value={orderType}
          onChange={(v) => setOrderType(v as PaperOrderType)}
        />

        <Field label="Quantity">
          <input
            className="input w-full"
            type="number"
            step="any"
            min="0"
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
          />
        </Field>

        {needsLimit && (
          <Field label="Limit price">
            <input
              className="input w-full"
              type="number"
              step="any"
              min="0"
              placeholder={last !== null ? fmtNum(last) : ""}
              value={limitPrice}
              onChange={(e) => setLimitPrice(e.target.value)}
            />
          </Field>
        )}

        {needsTrigger && (
          <Field label="Trigger price">
            <input
              className="input w-full"
              type="number"
              step="any"
              min="0"
              value={triggerPrice}
              onChange={(e) => setTriggerPrice(e.target.value)}
            />
          </Field>
        )}

        <div className="border-t border-terminal-border pt-2 space-y-1">
          <Line label="Order value" value={fmtMoney(value, currency)} />
          <Line
            label="Charges"
            value={fmtMoney(fees, currency)}
            hint={charges.data && fees > 0 ? chargeBreakdown(charges.data) : undefined}
          />
          <Line
            label={side === "BUY" ? "Cash required" : "Net credit"}
            value={fmtMoney(required, currency)}
            strong
          />
          <Line
            label="Available"
            value={available !== null ? fmtMoney(available, currency) : "—"}
          />
        </div>

        <button
          onClick={submit}
          disabled={!ready}
          className={`w-full py-2 uppercase tracking-wider border disabled:opacity-30 ${
            side === "BUY"
              ? "border-terminal-green text-terminal-green hover:bg-terminal-green hover:text-black"
              : "border-terminal-red text-terminal-red hover:bg-terminal-red hover:text-black"
          }`}
        >
          {place.isPending ? "Placing…" : `${side} ${symbol}`}
        </button>

        {err && <div className="text-terminal-red">{err}</div>}
        {placed && placed.status !== "REJECTED" && (
          <div className="text-terminal-dim">
            #{placed.id} {placed.status.toLowerCase()}
            {placed.avg_fill_price !== null
              ? ` at ${fmtNum(placed.avg_fill_price)}`
              : " — resting until a 5m bar touches it"}
          </div>
        )}

        <p className="text-[10px] text-terminal-dim leading-relaxed pt-1">
          Simulated broker. Prices are Yahoo's, roughly 15 minutes delayed, and
          there is no order book — market orders fill at the last price and
          resting orders are matched against 5-minute bar highs and lows.
        </p>
      </div>
    </div>
  );
}

function useDebounced<T>(value: T, ms = 300): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return settled;
}

function chargeBreakdown(c: {
  brokerage: number;
  stt: number;
  exchange: number;
  sebi: number;
  stamp: number;
  gst: number;
}) {
  return [
    ["Brokerage", c.brokerage],
    ["STT", c.stt],
    ["Exchange", c.exchange],
    ["SEBI", c.sebi],
    ["Stamp", c.stamp],
    ["GST", c.gst],
  ]
    .filter(([, v]) => (v as number) > 0)
    .map(([k, v]) => `${k} ${fmtNum(v as number)}`)
    .join(" · ");
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="text-[10px] uppercase tracking-wider text-terminal-dim">
        {label}
      </span>
      <div className="mt-0.5">{children}</div>
    </label>
  );
}

function Segment({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { id: string; label: string }[];
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <Field label={label}>
      <div className="flex flex-wrap gap-1">
        {options.map((o) => (
          <button
            key={o.id}
            onClick={() => onChange(o.id)}
            className={`btn flex-1 whitespace-nowrap ${
              value === o.id ? "!border-terminal-amber !text-terminal-amber" : ""
            }`}
          >
            {o.label}
          </button>
        ))}
      </div>
    </Field>
  );
}

function Line({
  label,
  value,
  hint,
  strong,
}: {
  label: string;
  value: string;
  hint?: string;
  strong?: boolean;
}) {
  return (
    <div className="flex justify-between gap-2" title={hint}>
      <span className="text-terminal-dim">{label}</span>
      <span className={`num ${strong ? "text-terminal-amber" : ""}`}>{value}</span>
    </div>
  );
}

// ---- Tabs -------------------------------------------------------------------

function Positions({
  rows,
  onSelect,
  error,
}: {
  rows: PaperPosition[];
  onSelect: (s: string) => void;
  error: unknown;
}) {
  const squareOff = useSquareOff();

  if (error) return <Message tone="red">{(error as Error).message}</Message>;
  if (rows.length === 0) {
    return <Message>No positions. Place an order to open one.</Message>;
  }

  return (
    <Table
      head={[
        "Symbol", "Product", "Qty", "Avg", "Last", "Value", "Unrealized",
        "%", "Realized", "Charges", "Ccy",
      ]}
      right={[2, 3, 4, 5, 6, 7, 8, 9]}
    >
      {rows.map((p) => (
        <tr
          key={`${p.symbol}-${p.product}`}
          onClick={() => onSelect(p.symbol)}
          className="border-b border-terminal-border hover:bg-terminal-panelAlt cursor-pointer"
        >
          <Td className="font-bold text-terminal-amber">{p.symbol}</Td>
          <Td>
            <span className={p.product === "MIS" ? "text-terminal-amber" : ""}>
              {p.product}
            </span>
          </Td>
          <Td right className={colorClass(p.quantity)}>{fmtNum(p.quantity, 0)}</Td>
          <Td right>{fmtNum(p.avg_price)}</Td>
          <Td right>{fmtNum(p.last_price)}</Td>
          <Td right>{fmtNum(p.market_value)}</Td>
          <Td right className={colorClass(p.unrealized)}>{fmtNum(p.unrealized)}</Td>
          <Td right className={colorClass(p.unrealized_pct)}>{fmtPct(p.unrealized_pct)}</Td>
          <Td right className={colorClass(p.realized)}>{fmtNum(p.realized)}</Td>
          <Td right className="text-terminal-dim">{fmtNum(p.fees)}</Td>
          <Td className="text-terminal-dim">{p.currency}</Td>
        </tr>
      ))}
      <tr>
        <td colSpan={11} className="py-2 px-2">
          <button
            onClick={() => squareOff.mutate("MIS")}
            className="btn"
            disabled={squareOff.isPending}
          >
            Square off intraday only
          </button>
        </td>
      </tr>
    </Table>
  );
}

function Orders({ onSelect }: { onSelect: (s: string) => void }) {
  const { data, error } = usePaperOrders(undefined, { refetchInterval: 60_000 });
  const cancel = useCancelOrder();
  const orders = data?.orders ?? [];

  if (error) return <Message tone="red">{(error as Error).message}</Message>;
  if (orders.length === 0) return <Message>No orders yet.</Message>;

  return (
    <Table
      head={["Time", "Symbol", "Side", "Product", "Type", "Qty", "Price", "Trigger", "Status", "Fill", ""]}
      right={[5, 6, 7, 9, 10]}
    >
      {orders.map((o) => (
        <tr key={o.id} className="border-b border-terminal-border hover:bg-terminal-panelAlt">
          <Td className="text-terminal-dim">{clock(o.placed_at)}</Td>
          <Td
            className="font-bold text-terminal-amber cursor-pointer"
            onClick={() => onSelect(o.symbol)}
          >
            {o.symbol}
          </Td>
          <Td className={o.side === "BUY" ? "text-terminal-green" : "text-terminal-red"}>
            {o.side}
          </Td>
          <Td>{o.product}</Td>
          <Td>{o.order_type}</Td>
          <Td right>{fmtNum(o.quantity, 0)}</Td>
          <Td right>{fmtNum(o.limit_price)}</Td>
          <Td right>{fmtNum(o.trigger_price)}</Td>
          <Td>
            <span className={statusClass(o.status)} title={o.reject_reason || undefined}>
              {o.status}
            </span>
          </Td>
          <Td right>{fmtNum(o.avg_fill_price)}</Td>
          <Td right>
            {o.status === "OPEN" && (
              <button onClick={() => cancel.mutate(o.id)} className="text-terminal-red">
                ×
              </button>
            )}
          </Td>
        </tr>
      ))}
    </Table>
  );
}

function Trades({ onSelect }: { onSelect: (s: string) => void }) {
  const { data, error } = usePaperTrades();
  const trades = data?.trades ?? [];

  if (error) return <Message tone="red">{(error as Error).message}</Message>;
  if (trades.length === 0) return <Message>No fills yet.</Message>;

  return (
    <Table
      head={["Time", "Symbol", "Side", "Product", "Qty", "Price", "Charges", "Priced on", "Ledger"]}
      right={[4, 5, 6]}
    >
      {trades.map((t) => (
        <tr key={t.id} className="border-b border-terminal-border hover:bg-terminal-panelAlt">
          <Td className="text-terminal-dim">{clock(t.filled_at)}</Td>
          <Td
            className="font-bold text-terminal-amber cursor-pointer"
            onClick={() => onSelect(t.symbol)}
          >
            {t.symbol}
          </Td>
          <Td className={t.side === "BUY" ? "text-terminal-green" : "text-terminal-red"}>
            {t.side}
          </Td>
          <Td>{t.product}</Td>
          <Td right>{fmtNum(t.quantity, 0)}</Td>
          <Td right>{fmtNum(t.price)}</Td>
          <Td right className="text-terminal-dim">{fmtNum(t.fees)}</Td>
          <Td className="text-terminal-dim">
            {FILL_BASIS_LABEL[t.fill_basis] ?? t.fill_basis}
          </Td>
          <Td className="text-terminal-dim">{t.tx_id ? `tx #${t.tx_id}` : "—"}</Td>
        </tr>
      ))}
    </Table>
  );
}

function Funds() {
  const { data, error } = usePaperAccount();
  const reset = useResetPaperAccount();
  const wallets = data?.wallets ?? [];

  if (error) return <Message tone="red">{(error as Error).message}</Message>;

  return (
    <div className="p-2 text-xs">
      {wallets.length === 0 && (
        <Message>
          Wallets open on your first order — one per currency, never converted
          between them.
        </Message>
      )}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-2">
        {wallets.map((w) => (
          <div key={w.currency} className="panel p-2">
            <div className="text-terminal-amber text-[10px] uppercase tracking-wider mb-1">
              {w.currency}
            </div>
            <div className="text-lg num text-terminal-amber">
              {fmtMoney(w.equity, w.currency)}
            </div>
            <div className="text-terminal-dim mb-1">equity</div>
            <Line label="Cash" value={fmtMoney(w.cash, w.currency)} />
            <Line label="Invested" value={fmtMoney(w.invested, w.currency)} />
            <Line label="Market value" value={fmtMoney(w.market_value, w.currency)} />
            <Line label="Charges paid" value={fmtMoney(w.fees, w.currency)} />
            <div className="flex justify-between border-t border-terminal-border mt-1 pt-1">
              <span className="text-terminal-dim">P&amp;L on opening balance</span>
              <span className={`num ${colorClass(w.pnl)}`}>
                {fmtMoney(w.pnl, w.currency)}
              </span>
            </div>
          </div>
        ))}
      </div>
      <button
        onClick={() => {
          if (
            confirm(
              "Reset the paper account? Orders, fills and the transactions they " +
                "wrote into Portfolio are all removed, and cash returns to the " +
                "opening balance. Your real transactions are untouched."
            )
          ) {
            reset.mutate(undefined);
          }
        }}
        className="btn mt-3 text-terminal-red border-terminal-red"
      >
        Reset paper account
      </button>
    </div>
  );
}

function Stats() {
  const { data, error } = usePaperStats();
  if (error) return <Message tone="red">{(error as Error).message}</Message>;
  if (!data) return <Message>loading…</Message>;
  if (data.trades === 0) {
    return <Message>No closed trades yet — stats start once you take something off.</Message>;
  }

  return (
    <div className="p-2 text-xs space-y-3">
      <div className="grid grid-cols-[repeat(auto-fit,minmax(120px,1fr))] gap-2">
        <Stat label="Closed trades" value={String(data.trades)} />
        <Stat label="Wins" value={String(data.wins)} tone="green" />
        <Stat label="Losses" value={String(data.losses)} tone="red" />
        <Stat
          label="Win rate"
          value={data.win_rate !== null ? `${data.win_rate.toFixed(0)}%` : "—"}
        />
      </div>
      {Object.entries(data.by_currency).map(([ccy, b]) => (
        <div key={ccy} className="panel p-2">
          <div className="text-terminal-amber text-[10px] uppercase tracking-wider mb-1">
            {ccy}
          </div>
          <Line label="Realized" value={fmtMoney(b.realized, ccy)} />
          <Line label="Charges" value={fmtMoney(b.fees, ccy)} />
          <Line label="Net of charges" value={fmtMoney(b.net_realized, ccy)} strong />
          <Line label="Best trade" value={fmtMoney(b.best, ccy)} />
          <Line label="Worst trade" value={fmtMoney(b.worst, ccy)} />
          <Line
            label="Profit factor"
            value={b.profit_factor !== null ? b.profit_factor.toFixed(2) : "—"}
          />
        </div>
      ))}
    </div>
  );
}

function Stat({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: "green" | "red";
}) {
  const color =
    tone === "green" ? "text-terminal-green" : tone === "red" ? "text-terminal-red" : "text-terminal-amber";
  return (
    <div className="panel p-2">
      <div className="text-terminal-dim text-[10px] uppercase tracking-wider">{label}</div>
      <div className={`text-lg num ${color}`}>{value}</div>
    </div>
  );
}

// ---- Small shared bits ------------------------------------------------------

function statusClass(status: string): string {
  if (status === "FILLED") return "text-terminal-green";
  if (status === "REJECTED") return "text-terminal-red";
  if (status === "OPEN") return "text-terminal-amber";
  return "text-terminal-dim";
}

/** Fills are same-session events; the date is noise, the time is not. */
function clock(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
}

function Message({
  children,
  tone,
}: {
  children: React.ReactNode;
  tone?: "red";
}) {
  return (
    <div className={`p-3 text-xs ${tone === "red" ? "text-terminal-red" : "text-terminal-dim"}`}>
      {children}
    </div>
  );
}

/** `right` lists the column indices that hold numbers. */
function Table({
  head,
  right = [],
  children,
}: {
  head: string[];
  right?: number[];
  children: React.ReactNode;
}) {
  const numeric = new Set(right);
  return (
    <table className="w-full text-xs border-collapse">
      <thead>
        <tr className="text-terminal-dim border-b border-terminal-border">
          {head.map((h, i) => (
            <th
              key={h || i}
              className={`py-1 px-2 ${numeric.has(i) ? "text-right" : "text-left"}`}
            >
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>{children}</tbody>
    </table>
  );
}

function Td({
  children,
  right,
  className = "",
  onClick,
}: {
  children: React.ReactNode;
  right?: boolean;
  className?: string;
  onClick?: () => void;
}) {
  return (
    <td
      onClick={onClick}
      className={`py-1 px-2 ${right ? "text-right num" : ""} ${className}`}
    >
      {children}
    </td>
  );
}
