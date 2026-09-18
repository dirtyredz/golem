/**
 * The REAL `StatSampleSource`, derived from the outcome log. The dashboard is a separate process
 * reading files, so it has no live adapter snapshot — the log carries no current vitals or
 * inventory (a documented [P7] gap: a true live lane needs George to emit `stat_sample`s, see
 * docs/BACKLOG.md). What the log DOES afford is the planner's spend: one cumulative-cost sample per
 * `decision` record. Vitals/resources are therefore empty here, and the Vitals panel shows its
 * "waiting for the live lane" state until George emits samples.
 *
 * It taps the same `LogSource` the historical view uses, so cost never disagrees with the log.
 */

import type { StatSample } from "../model/live.js";
import type { LogSource, StatSampleSource, Unsubscribe } from "./sources.js";

/** How many cost samples to keep for a fresh client's trend window. */
const SAMPLE_HISTORY = 240;

export interface CostSampleSource extends StatSampleSource {
  close(): void;
}

function costSample(tick: number, wallClock: string, cumulative: number): StatSample {
  return { tick, wallClock, stats: [], resources: [], costUsd: cumulative };
}

export function createCostSampleSource(log: LogSource): CostSampleSource {
  const samples: StatSample[] = [];
  const listeners = new Set<(sample: StatSample) => void>();
  let cumulative = 0;

  for (const record of log.snapshot()) {
    if (record.kind !== "decision") continue;
    cumulative += record.payload.costUsd;
    samples.push(costSample(record.tick, record.wallClock, cumulative));
  }
  if (samples.length > SAMPLE_HISTORY) samples.splice(0, samples.length - SAMPLE_HISTORY);

  const unsubscribe = log.subscribe((record) => {
    if (record.kind !== "decision") return;
    cumulative += record.payload.costUsd;
    const sample = costSample(record.tick, record.wallClock, cumulative);
    samples.push(sample);
    if (samples.length > SAMPLE_HISTORY) samples.shift();
    for (const listener of listeners) listener(sample);
  });

  return {
    recent: () => samples.slice(),
    subscribe(listener: (sample: StatSample) => void): Unsubscribe {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    close() {
      unsubscribe();
      listeners.clear();
    },
  };
}
