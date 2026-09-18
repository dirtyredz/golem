/**
 * The sample world's clock: one origin and one tick rate shared by the log excerpt, the live
 * script, and the stat-sample lane, so `tick` and `wallClock` stay linear across all of them and
 * the Stats charts can plot cost over wall-clock without a seam between snapshot and live data.
 */

export const SAMPLE_T0 = Date.parse("2026-09-18T14:00:00.000Z");

/** Ticks run at 20/s (50 ms each). */
export const TICKS_PER_SECOND = 20;

export function wallClockAt(tick: number): string {
  return new Date(SAMPLE_T0 + tick * (1000 / TICKS_PER_SECOND)).toISOString();
}

/** The envelope's time fields for one tick. */
export function at(tick: number): { tick: number; wallClock: string } {
  return { tick, wallClock: wallClockAt(tick) };
}
