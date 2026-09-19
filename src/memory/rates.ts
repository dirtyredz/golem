/**
 * Rate analytics over the episodic outcome log (ROADMAP P4 cost hardening). Two rates the cost model
 * and the dashboard's Stats panel care about: **decisions per hour** (planner spend cadence — it
 * should be flat or declining as the skill library matures, docs/ARCHITECTURE.md §5) and **deaths per
 * hour** (survival — it should trend down over a healthy run). Both are read straight off the records
 * already in the log (`decision`, `died`), so no new record kind is needed.
 *
 * Pure functions over `OutcomeRecord[]`, bucketed by the record's real-time `wallClock` — the same
 * clock cost accrues on. `data/runtime/` is the source; the dashboard is a reader (ADR-026) and can
 * call these against the log it already tails.
 */

import type { OutcomeRecord } from "./outcome-log-types.js";

export const HOUR_MS = 3_600_000;

/** Counts inside one clock-hour bucket. */
export interface RateBucket {
  /** ISO timestamp of the hour's start (floored to the hour). */
  readonly hourStart: string;
  readonly decisions: number;
  readonly deaths: number;
}

function floorToHour(ms: number): number {
  return Math.floor(ms / HOUR_MS) * HOUR_MS;
}

/** Bucket the log into clock-hours, oldest first. Only hours that carry a record appear. */
export function ratesPerHour(records: readonly OutcomeRecord[]): RateBucket[] {
  const buckets = new Map<number, { decisions: number; deaths: number }>();
  for (const record of records) {
    if (record.kind !== "decision" && record.kind !== "died") continue;
    const ms = Date.parse(record.wallClock);
    if (Number.isNaN(ms)) continue;
    const key = floorToHour(ms);
    const bucket = buckets.get(key) ?? { decisions: 0, deaths: 0 };
    if (record.kind === "decision") bucket.decisions += 1;
    else bucket.deaths += 1;
    buckets.set(key, bucket);
  }
  return [...buckets.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([key, b]) => ({ hourStart: new Date(key).toISOString(), ...b }));
}

/** Records of a given kind inside the trailing `windowMs` as of `at`. */
function countInWindow(
  records: readonly OutcomeRecord[],
  kind: OutcomeRecord["kind"],
  windowMs: number,
  at: number,
): number {
  const cutoff = at - windowMs;
  let n = 0;
  for (const record of records) {
    if (record.kind !== kind) continue;
    const ms = Date.parse(record.wallClock);
    if (!Number.isNaN(ms) && ms > cutoff && ms <= at) n += 1;
  }
  return n;
}

/** Decisions in the trailing hour as of `at` (defaults to now) — the planner's current spend cadence. */
export function decisionsPerHour(
  records: readonly OutcomeRecord[],
  at: number = Date.now(),
  windowMs: number = HOUR_MS,
): number {
  return countInWindow(records, "decision", windowMs, at) / (windowMs / HOUR_MS);
}

/** Deaths in the trailing hour as of `at` (defaults to now). */
export function deathsPerHour(
  records: readonly OutcomeRecord[],
  at: number = Date.now(),
  windowMs: number = HOUR_MS,
): number {
  return countInWindow(records, "died", windowMs, at) / (windowMs / HOUR_MS);
}

/**
 * The slope of a rate across its hourly buckets: negative = declining (good for both decisions and
 * deaths), positive = growing. A simple least-squares slope in "count per hour, per hour". Fewer than
 * two buckets → 0 (no trend yet).
 */
export function rateTrend(buckets: readonly RateBucket[], pick: (b: RateBucket) => number): number {
  const n = buckets.length;
  if (n < 2) return 0;
  const xs = buckets.map((_, i) => i);
  const ys = buckets.map(pick);
  const meanX = xs.reduce((s, x) => s + x, 0) / n;
  const meanY = ys.reduce((s, y) => s + y, 0) / n;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    num += (xs[i]! - meanX) * (ys[i]! - meanY);
    den += (xs[i]! - meanX) ** 2;
  }
  return den === 0 ? 0 : num / den;
}
