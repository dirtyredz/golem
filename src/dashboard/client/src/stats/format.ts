/**
 * Number and time formatting shared by the Stats sections: dollars at planner precision, compact
 * counts for tiles, elapsed run time for x axes and tooltips.
 */

export const usd = (value: number): string => `$${value.toFixed(4)}`;

/** Axis-tick dollars: fewer digits, still unambiguous at sub-cent scale. */
export const usdTick = (value: number): string =>
  value >= 1 ? `$${value.toFixed(2)}` : `$${value.toFixed(3)}`;

/** 1284 → "1.3K", 12345678 → "12.3M"; small values unchanged. */
export function compact(value: number): string {
  if (Math.abs(value) >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (Math.abs(value) >= 10_000) return `${(value / 1_000).toFixed(1)}K`;
  return value.toLocaleString();
}

/** Milliseconds since run start → "m:ss" (or "h:mm:ss" past an hour). */
export function elapsed(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = h > 0 ? String(m).padStart(2, "0") : String(m);
  return `${h > 0 ? `${h}:` : ""}${mm}:${String(s).padStart(2, "0")}`;
}

/** A clock reading for an ISO timestamp, in the viewer's zone. */
export function clockTime(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleTimeString([], { hour12: false });
}

export function percent(part: number, whole: number): string {
  return whole > 0 ? `${Math.round((part / whole) * 100)}%` : "—";
}
