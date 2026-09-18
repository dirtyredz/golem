/**
 * Drifting vitals for the live lane, in two parts: a deterministic SEEDED HISTORY that walks the
 * log excerpt (health hits 0 at each `died`, resets at `respawned`, food slowly falls) so the
 * Stats panel has a trend on first paint, and the LIVE step that keeps drifting after it.
 * Cumulative cost is always the sum of `decision.costUsd` up to the sample's tick, so the live
 * lane never disagrees with the historical record.
 */

import type { LogRecord } from "../model/envelope.js";
import type { StatSample } from "../model/live.js";
import { wallClockAt } from "./clock.js";

export type Rng = () => number;

/** mulberry32 — small, deterministic, good enough for drift. */
export function createRng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function drift(rng: Rng, value: number, max: number, step: number, bias = -0.45): number {
  const delta = Math.round((rng() + bias) * step);
  return clamp(value + delta, 0, max);
}

/** Sum of `decision.costUsd` over records at or before `uptoTick` (all records by default). */
export function sumDecisionCost(records: readonly LogRecord[], uptoTick = Infinity): number {
  let total = 0;
  for (const record of records) {
    if (record.kind === "decision" && record.tick <= uptoTick) total += record.payload.costUsd;
  }
  return total;
}

interface Vitals {
  readonly health: number;
  readonly food: number;
}

function sampleAt(
  tick: number,
  wallClock: string,
  vitals: Vitals,
  resources: StatSample["resources"],
  records: readonly LogRecord[],
): StatSample {
  return {
    tick,
    wallClock,
    stats: [
      { id: "stat_3", value: vitals.health, max: 20 },
      { id: "stat_11", value: vitals.food, max: 20 },
      { id: "stat_27", value: 300, max: 300 },
    ],
    resources,
    costUsd: sumDecisionCost(records, tick),
  };
}

const DEFAULT_RESOURCES: StatSample["resources"] = [
  { item: "item_12", count: 3 },
  { item: "item_77", count: 6 },
  { item: "item_31", count: 5 },
  { item: "item_204", count: 1 },
];

export interface SeedOptions {
  /** First sample tick. */
  readonly fromTick: number;
  /** Last sample tick (inclusive if on the step grid). */
  readonly toTick: number;
  readonly stepTicks: number;
  readonly seed?: number;
}

/**
 * A history of samples over the log excerpt. Deterministic for a given seed; the vitals follow
 * the story (a `died` record zeroes health at its tick, `respawned` restores both bars).
 */
export function seedStatSamples(records: readonly LogRecord[], options: SeedOptions): StatSample[] {
  const rng = createRng(options.seed ?? 7);
  const deaths = records.filter((r) => r.kind === "died").map((r) => r.tick);
  const respawns = records.filter((r) => r.kind === "respawned").map((r) => r.tick);

  const samples: StatSample[] = [];
  let vitals: Vitals = { health: 18, food: 19 };
  let resources = DEFAULT_RESOURCES;
  let previousTick = options.fromTick - options.stepTicks;

  for (let tick = options.fromTick; tick <= options.toTick; tick += options.stepTicks) {
    const died = deaths.some((t) => t > previousTick && t <= tick);
    const respawned = respawns.some((t) => t > previousTick && t <= tick);
    if (died) {
      vitals = { health: 0, food: vitals.food };
    } else if (respawned) {
      vitals = { health: 20, food: 20 };
      resources = resources.map((r) => (r.item === "item_204" ? r : { ...r, count: 0 }));
    } else if (vitals.health > 0) {
      vitals = {
        health: drift(rng, vitals.health, 20, 3, -0.4),
        food: drift(rng, vitals.food, 20, 2, -0.6),
      };
      resources = resources.map((r) =>
        r.item === "item_204" ? r : { ...r, count: clamp(r.count + (rng() < 0.25 ? 1 : 0), 0, 64) },
      );
    }
    samples.push(sampleAt(tick, wallClockAt(tick), vitals, resources, records));
    previousTick = tick;
  }
  return samples;
}

/** The next live sample after `previous`: a small drift on every bar, cost re-summed from the log. */
export function nextStatSample(
  previous: StatSample | undefined,
  tick: number,
  records: readonly LogRecord[],
  rng: Rng = Math.random,
): StatSample {
  const prevStat = (id: string, fallback: number) =>
    previous?.stats.find((s) => s.id === id)?.value ?? fallback;
  const prevResource = (item: string, fallback: number) =>
    previous?.resources.find((r) => r.item === item)?.count ?? fallback;

  const vitals: Vitals = {
    health: drift(rng, prevStat("stat_3", 17), 20, 3),
    food: drift(rng, prevStat("stat_11", 12), 20, 2),
  };
  const resources: StatSample["resources"] = [
    { item: "item_12", count: clamp(prevResource("item_12", 3) + (rng() < 0.3 ? 1 : 0), 0, 64) },
    { item: "item_77", count: prevResource("item_77", 6) },
    { item: "item_31", count: clamp(prevResource("item_31", 5) + (rng() < 0.5 ? 1 : 0), 0, 64) },
    { item: "item_204", count: 1 },
  ];
  return sampleAt(tick, wallClockAt(tick), vitals, resources, records);
}
