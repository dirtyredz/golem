/**
 * Sample-backed `DashboardSources`: serves the hand-written log excerpt, appends the live script
 * on a timer, and emits a drifting `stat_sample` on another — seeded with a history over the
 * excerpt so the vitals trend is there on first connect. This is the stand-in for the real
 * `data/runtime/` tail (docs/BACKLOG.md); nothing here touches the agent.
 */

import type { LogRecord } from "../model/envelope.js";
import type { StatSample } from "../model/live.js";
import type { DashboardSources, LogSource, StatSampleSource } from "../server/sources.js";
import { TICKS_PER_SECOND, wallClockAt } from "./clock.js";
import { SAMPLE_LIVE_SCRIPT, SAMPLE_LOG } from "./log.js";
import { nextStatSample, seedStatSamples } from "./stat-samples.js";

export interface SampleSourceOptions {
  /** Interval between live-script records. `0` disables the live append. */
  readonly recordIntervalMs: number;
  /** Interval between stat samples. `0` disables the live lane. */
  readonly sampleIntervalMs: number;
}

/** How many samples the source keeps and replays to a fresh client. */
const SAMPLE_HISTORY = 120;

export function createSampleSources(options: SampleSourceOptions): DashboardSources {
  const records: LogRecord[] = [...SAMPLE_LOG];
  const recordListeners = new Set<(record: LogRecord) => void>();
  const sampleListeners = new Set<(sample: StatSample) => void>();
  const timers: NodeJS.Timeout[] = [];

  const lastRecordTick = records.at(-1)?.tick ?? 0;
  const stepTicks = Math.max(1, Math.round((options.sampleIntervalMs / 1000) * TICKS_PER_SECOND));
  // Seed a history at the live cadence, ending where the excerpt ends.
  const samples: StatSample[] = seedStatSamples(records, {
    fromTick: Math.max(0, lastRecordTick - stepTicks * (SAMPLE_HISTORY - 1)),
    toTick: lastRecordTick,
    stepTicks: options.sampleIntervalMs > 0 ? stepTicks : 40,
  });
  let tick = Math.max(lastRecordTick, samples.at(-1)?.tick ?? 0);
  let scriptIndex = 0;

  const log: LogSource = {
    snapshot: () => records.slice(),
    subscribe(listener) {
      recordListeners.add(listener);
      return () => recordListeners.delete(listener);
    },
  };

  const stats: StatSampleSource = {
    recent: () => samples.slice(),
    subscribe(listener) {
      sampleListeners.add(listener);
      return () => sampleListeners.delete(listener);
    },
  };

  if (options.sampleIntervalMs > 0) {
    timers.push(
      setInterval(() => {
        tick += stepTicks;
        const sample = nextStatSample(samples.at(-1), tick, records);
        samples.push(sample);
        if (samples.length > SAMPLE_HISTORY) samples.splice(0, samples.length - SAMPLE_HISTORY);
        for (const listener of sampleListeners) listener(sample);
      }, options.sampleIntervalMs),
    );
  }

  if (options.recordIntervalMs > 0) {
    timers.push(
      setInterval(() => {
        const template = SAMPLE_LIVE_SCRIPT[scriptIndex % SAMPLE_LIVE_SCRIPT.length];
        scriptIndex += 1;
        if (!template) return;
        const record = {
          seq: records.length + 1,
          tick,
          wallClock: wallClockAt(tick),
          ...template,
        } as LogRecord;
        records.push(record);
        for (const listener of recordListeners) listener(record);
      }, options.recordIntervalMs),
    );
  }

  return {
    log,
    stats,
    close() {
      for (const timer of timers) clearInterval(timer);
      recordListeners.clear();
      sampleListeners.clear();
    },
  };
}
