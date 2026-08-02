import { useEffect, useRef, useState } from "react";
import {
  createChart,
  type IChartApi,
  type ISeriesApi,
  type Time,
  type UTCTimestamp,
  type CandlestickData,
  type HistogramData,
  ColorType,
} from "lightweight-charts";
import { api } from "../lib/api";

// UI button label → backend (period, interval) pair.
// 1d/1w map to intraday so the user sees price action within the day/week.
const PERIODS = ["1d", "1w", "1mo", "3mo", "6mo", "1y", "2y", "5y", "max"] as const;
type Period = (typeof PERIODS)[number];

const PERIOD_TO_API: Record<Period, { period: string; interval: string; label: string }> = {
  "1d": { period: "1d", interval: "5m", label: "1D · 5m" },
  "1w": { period: "5d", interval: "30m", label: "1W · 30m" },
  "1mo": { period: "1mo", interval: "1d", label: "1M · Daily" },
  "3mo": { period: "3mo", interval: "1d", label: "3M · Daily" },
  "6mo": { period: "6mo", interval: "1d", label: "6M · Daily" },
  "1y": { period: "1y", interval: "1d", label: "1Y · Daily" },
  "2y": { period: "2y", interval: "1d", label: "2Y · Daily" },
  "5y": { period: "5y", interval: "1wk", label: "5Y · Weekly" },
  "max": { period: "max", interval: "1mo", label: "Max · Monthly" },
};

const isIntraday = (p: Period) =>
  ["5m", "15m", "30m", "60m", "1h"].includes(PERIOD_TO_API[p].interval);

interface Props {
  symbol: string;
}

export function Chart({ symbol }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const candleRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const volRef = useRef<ISeriesApi<"Histogram"> | null>(null);
  const [period, setPeriod] = useState<Period>("1y");
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [change, setChange] = useState<{ abs: number; pct: number; from: number; to: number } | null>(null);

  // Init chart once
  useEffect(() => {
    if (!containerRef.current) return;
    const chart = createChart(containerRef.current, {
      layout: {
        background: { type: ColorType.Solid, color: "#0a0a0a" },
        textColor: "#e6e6e6",
        fontFamily: "JetBrains Mono, Menlo, monospace",
      },
      grid: {
        vertLines: { color: "#1a1a1a" },
        horzLines: { color: "#1a1a1a" },
      },
      rightPriceScale: { borderColor: "#222" },
      timeScale: { borderColor: "#222", timeVisible: false, secondsVisible: false },
      crosshair: { mode: 1 },
    });
    const candle = chart.addCandlestickSeries({
      upColor: "#00ff88",
      downColor: "#ff3b3b",
      borderUpColor: "#00ff88",
      borderDownColor: "#ff3b3b",
      wickUpColor: "#00ff88",
      wickDownColor: "#ff3b3b",
    });
    const vol = chart.addHistogramSeries({
      color: "#444",
      priceFormat: { type: "volume" },
      priceScaleId: "vol",
    });
    chart.priceScale("vol").applyOptions({ scaleMargins: { top: 0.85, bottom: 0 } });
    chartRef.current = chart;
    candleRef.current = candle;
    volRef.current = vol;

    const ro = new ResizeObserver(() => {
      if (containerRef.current && chartRef.current) {
        chartRef.current.applyOptions({
          width: containerRef.current.clientWidth,
          height: containerRef.current.clientHeight,
        });
      }
    });
    ro.observe(containerRef.current);

    return () => {
      ro.disconnect();
      chart.remove();
      chartRef.current = null;
    };
  }, []);

  // Load data on symbol/period change.
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setErr(null);
    const intraday = isIntraday(period);
    const { period: apiPeriod, interval: apiInterval } = PERIOD_TO_API[period];

    // Show time-of-day on intraday, hide it (use BusinessDay axis) on daily+.
    chartRef.current?.timeScale().applyOptions({
      timeVisible: intraday,
      secondsVisible: false,
    });

    const toBarTime = (t: string | number): Time =>
      typeof t === "number" ? (t as UTCTimestamp) : (t as Time);

    api
      .history(symbol, apiPeriod, apiInterval)
      .then((r) => {
        if (cancelled) return;
        if (!candleRef.current || !volRef.current) return;
        const candles: CandlestickData[] = r.bars
          .filter(
            (b) =>
              b.open !== null && b.high !== null && b.low !== null && b.close !== null
          )
          .map((b) => ({
            time: toBarTime(b.time),
            open: b.open as number,
            high: b.high as number,
            low: b.low as number,
            close: b.close as number,
          }));
        const vol: HistogramData[] = r.bars.map((b) => ({
          time: toBarTime(b.time),
          value: b.volume,
          color:
            (b.close ?? 0) >= (b.open ?? 0) ? "rgba(0,255,136,0.4)" : "rgba(255,59,59,0.4)",
        }));
        candleRef.current.setData(candles);
        volRef.current.setData(vol);
        chartRef.current?.timeScale().fitContent();

        if (candles.length === 0) {
          setChange(null);
          setErr(intraday
            ? "No intraday bars (market closed or symbol has no intraday feed)"
            : "No price history available"
          );
        } else {
          // % change across the visible window: first bar's open → last bar's close.
          // Using `open` of the first bar (rather than its close) makes "1d" feel
          // like the conventional day-change reading.
          const from = candles[0].open;
          const to = candles[candles.length - 1].close;
          if (from > 0 && Number.isFinite(from) && Number.isFinite(to)) {
            const abs = to - from;
            const pct = (abs / from) * 100;
            setChange({ abs, pct, from, to });
          } else {
            setChange(null);
          }
        }
      })
      .catch((e) => {
        if (cancelled) return;
        setErr(e.message);
        setChange(null);
      })
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [symbol, period]);

  return (
    // Fills its grid-row (Terminal.tsx pins this row to 3fr of the column).
    // h-full + min-h-0 lets the inner chart container correctly absolute-fill.
    <div className="panel h-full min-h-0 flex flex-col">
      <div className="panel-header">
        <span>
          {symbol} — <span className="text-terminal-dim">{PERIOD_TO_API[period].label}</span>
        </span>
        <div className="flex gap-1">
          {PERIODS.map((p) => (
            <button
              key={p}
              onClick={() => setPeriod(p)}
              className={`btn ${period === p ? "border-terminal-amber text-terminal-amber" : ""}`}
              title={PERIOD_TO_API[p].label}
            >
              {p}
            </button>
          ))}
        </div>
      </div>
      <div className="relative flex-1 min-h-0">
        <div ref={containerRef} className="absolute inset-0" />
        {change && !err && (
          <div
            className="absolute top-2 left-2 text-xs font-mono pointer-events-none select-none bg-black/70 px-2 py-1 rounded border border-terminal-border"
            style={{ zIndex: 50 }}
          >
            <span className="text-terminal-dim mr-1">{period.toUpperCase()}</span>
            <span className={change.pct >= 0 ? "text-terminal-green" : "text-terminal-red"}>
              {change.pct >= 0 ? "▲" : "▼"} {change.pct >= 0 ? "+" : ""}
              {change.abs.toFixed(2)} ({change.pct >= 0 ? "+" : ""}
              {change.pct.toFixed(2)}%)
            </span>
          </div>
        )}
        {loading && (
          <div className="absolute top-2 right-2 text-xs text-terminal-amber">loading…</div>
        )}
        {err && (
          <div className="absolute inset-0 flex items-center justify-center text-xs text-terminal-red">
            {err}
          </div>
        )}
      </div>
    </div>
  );
}
