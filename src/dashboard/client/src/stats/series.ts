/**
 * Time-series selectors for the Stats charts, all on one clock: milliseconds since the run's
 * first record. The cost curve (per decision), the discovery history (per category, per probe
 * snapshot), the life events (died / respawned), and the vitals trend off the live samples.
 * Pure selectors over store state; the sections only render them.
 */

import { useMemo } from "react";

import type { StatId } from "../../../../adapter/index.js";
import type { DiedRecord, RespawnedRecord } from "../../../model/envelope.js";
import type { StatSample } from "../../../model/live.js";
import { useDashboardStore } from "../store/dashboard-store.js";

export interface RunClock {
  /** Wall-clock ms of the run's first record (or first sample when the log is empty). */
  readonly startMs: number;
  /** Where "now" is on that axis — the latest record or sample. */
  readonly endMs: number;
  elapsedOf(wallClock: string): number;
}

function parseMs(iso: string | undefined): number | undefined {
  if (iso === undefined) return undefined;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? undefined : ms;
}

export function useRunClock(): RunClock {
  const records = useDashboardStore((s) => s.records);
  const samples = useDashboardStore((s) => s.samples);
  return useMemo(() => {
    const starts = [parseMs(records[0]?.wallClock), parseMs(samples[0]?.wallClock)].filter(
      (v): v is number => v !== undefined,
    );
    const ends = [parseMs(records.at(-1)?.wallClock), parseMs(samples.at(-1)?.wallClock)].filter(
      (v): v is number => v !== undefined,
    );
    const startMs = starts.length > 0 ? Math.min(...starts) : 0;
    const endMs = ends.length > 0 ? Math.max(...ends) : startMs;
    return {
      startMs,
      endMs,
      elapsedOf: (wallClock) => Math.max(0, (parseMs(wallClock) ?? startMs) - startMs),
    };
  }, [records, samples]);
}

export interface CostPoint {
  readonly x: number;
  readonly tick: number;
  readonly cumulative: number;
  readonly costUsd: number;
  readonly model: string;
}

/** Cumulative planner spend, one point per `decision`, ascending. */
export function useCostCurve(): readonly CostPoint[] {
  const records = useDashboardStore((s) => s.records);
  const clock = useRunClock();
  return useMemo(() => {
    const points: CostPoint[] = [];
    let cumulative = 0;
    for (const record of records) {
      if (record.kind !== "decision") continue;
      cumulative += record.payload.costUsd;
      points.push({
        x: clock.elapsedOf(record.wallClock),
        tick: record.tick,
        cumulative,
        costUsd: record.payload.costUsd,
        model: record.payload.model,
      });
    }
    return points;
  }, [records, clock]);
}

export interface DiscoveryPoint {
  readonly x: number;
  readonly tick: number;
  readonly discovered: number;
  readonly total: number;
}

export interface DiscoveryHistory {
  readonly category: string;
  /** Slot by first appearance in the log — a category keeps its colour for the whole run. */
  readonly slot: number;
  readonly points: readonly DiscoveryPoint[];
}

/** Each category's `discovery` snapshots in order, categories in order of first appearance. */
export function useDiscoveryHistory(): readonly DiscoveryHistory[] {
  const records = useDashboardStore((s) => s.records);
  const clock = useRunClock();
  return useMemo(() => {
    const byCategory = new Map<string, DiscoveryPoint[]>();
    for (const record of records) {
      if (record.kind !== "discovery") continue;
      const list = byCategory.get(record.payload.category) ?? [];
      list.push({
        x: clock.elapsedOf(record.wallClock),
        tick: record.tick,
        discovered: record.payload.discovered,
        total: record.payload.total,
      });
      byCategory.set(record.payload.category, list);
    }
    return [...byCategory.entries()].map(([category, points], slot) => ({
      category,
      slot,
      points,
    }));
  }, [records, clock]);
}

export type LifeEvent =
  | { readonly x: number; readonly record: DiedRecord }
  | { readonly x: number; readonly record: RespawnedRecord };

export function useLifeEvents(): readonly LifeEvent[] {
  const records = useDashboardStore((s) => s.records);
  const clock = useRunClock();
  return useMemo(
    () =>
      records.flatMap((record): LifeEvent[] =>
        record.kind === "died" || record.kind === "respawned"
          ? [{ x: clock.elapsedOf(record.wallClock), record } as LifeEvent]
          : [],
      ),
    [records, clock],
  );
}

export interface VitalTrend {
  readonly id: StatId;
  readonly max: number | undefined;
  readonly current: number;
  /** The reading `TREND_LOOKBACK` samples ago (or the oldest kept), for the tile delta. */
  readonly previous: number;
  readonly values: readonly number[];
  readonly wallClocks: readonly string[];
}

/** How many samples back the tile delta compares against (≈1 min at the 2 s cadence). */
export const TREND_LOOKBACK = 30;

/** One trend per stat id in the latest sample, values taken from every kept sample. */
export function useVitalsHistory(): readonly VitalTrend[] {
  const samples = useDashboardStore((s) => s.samples);
  return useMemo(() => {
    const latest: StatSample | undefined = samples.at(-1);
    if (!latest) return [];
    return latest.stats.map((stat) => {
      const values: number[] = [];
      const wallClocks: string[] = [];
      for (const sample of samples) {
        const reading = sample.stats.find((s) => s.id === stat.id);
        if (!reading) continue;
        values.push(reading.value);
        wallClocks.push(sample.wallClock);
      }
      const previous = values[Math.max(0, values.length - 1 - TREND_LOOKBACK)] ?? stat.value;
      return { id: stat.id, max: stat.max, current: stat.value, previous, values, wallClocks };
    });
  }, [samples]);
}
