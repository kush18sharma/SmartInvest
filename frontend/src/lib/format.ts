/** Number formatting helpers tuned for finance UIs. */

export function fmtNum(
  v: number | null | undefined,
  digits = 2,
  fallback = "—"
): string {
  if (v === null || v === undefined || Number.isNaN(v)) return fallback;
  return v.toLocaleString(undefined, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

export function fmtMoney(
  v: number | null | undefined,
  currency = "USD",
  digits = 2
): string {
  if (v === null || v === undefined || Number.isNaN(v)) return "—";
  try {
    return v.toLocaleString(undefined, {
      style: "currency",
      currency,
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    });
  } catch {
    return `${currency} ${fmtNum(v, digits)}`;
  }
}

export function fmtPct(v: number | null | undefined, digits = 2): string {
  if (v === null || v === undefined || Number.isNaN(v)) return "—";
  return `${v >= 0 ? "" : ""}${v.toFixed(digits)}%`;
}

export function fmtCompact(v: number | null | undefined): string {
  if (v === null || v === undefined || Number.isNaN(v)) return "—";
  const abs = Math.abs(v);
  if (abs >= 1e12) return `${(v / 1e12).toFixed(2)}T`;
  if (abs >= 1e9) return `${(v / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${(v / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `${(v / 1e3).toFixed(2)}K`;
  return v.toFixed(2);
}

export function fmtRatio(
  v: number | null | undefined,
  digits = 2,
  asPct = false
): string {
  if (v === null || v === undefined || Number.isNaN(v)) return "—";
  if (asPct) return `${(v * 100).toFixed(digits)}%`;
  return v.toFixed(digits);
}

/**
 * Price precision by magnitude, so one table can hold an index at 64,362, a
 * currency pair at 1.1527 and a token at 0.0004 without any of them losing
 * their meaningful digits.
 */
export function fmtPrice(v: number | null | undefined): string {
  if (v === null || v === undefined || Number.isNaN(v)) return "—";
  const abs = Math.abs(v);
  if (abs >= 100) return fmtNum(v, 2);
  if (abs >= 1) return fmtNum(v, 4);
  return fmtNum(v, 6);
}

/** Explicit '+' on gains: in a column of changes, the sign is the signal. */
export function fmtSigned(v: number | null | undefined, digits = 2): string {
  if (v === null || v === undefined || Number.isNaN(v)) return "—";
  return `${v > 0 ? "+" : ""}${fmtNum(v, digits)}`;
}

export function fmtPctSigned(v: number | null | undefined, digits = 2): string {
  if (v === null || v === undefined || Number.isNaN(v)) return "—";
  return `${v > 0 ? "+" : ""}${v.toFixed(digits)}%`;
}

export function colorClass(v: number | null | undefined): string {
  if (v === null || v === undefined || Number.isNaN(v)) return "text-terminal-dim";
  if (v > 0) return "text-terminal-green";
  if (v < 0) return "text-terminal-red";
  return "text-terminal-text";
}
