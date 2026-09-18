/**
 * Sample-backed `DashboardSources`: serves the hand-written log excerpt, appends the live script
 * on a timer, and emits a drifting `stat_sample` on another. This is the stand-in for the real
 * `data/runtime/` tail (docs/BACKLOG.md); nothing here touches the agent.
 */

import type { LogRecord } from "../model/envelope.js";
import type { StatSample } from "../model/live.js";
import type { DashboardSources, LogSource, StatSampleSource } from "../server/sources.js";
import { SAMPLE_LIVE_SCRIPT, SAMPLE_LOG } from "./log.js";
import { nextStatSample } from "./stat-samples.js";

export interface SampleSourceOptions {
  /** Interval between live-script records. `0` disables the live append. */
  readonly recordIntervalMs: number;
  /** Interval between stat samples. `0` disables the live lane. */
  readonly sampleIntervalMs: number;
}

const TICKS_PER_SECOND = 20;

export function createSampleSources(options: SampleSourceOptions): DashboardSources {
  const records: LogRecord[] = [...SAMPLE_LOG];
  const recordListeners = new Set<(record: LogRecord) => void>();
  const sampleListeners = new Set<(sample: StatSample) => void>();
  const timers: NodeJS.Timeout[] = [];

  const lastTick = () => records.at(-1)?.tick ?? 0;
  let tick = lastTick();
  let latestSample: StatSample | undefined;
  let scriptIndex = 0;

  const log: LogSource = {
    snapshot: () => records.slice(),
    subscribe(listener) {
      recordListeners.add(listener);
      return () => recordListeners.delete(listener);
    },
  };

  const stats: StatSampleSource = {
    latest: () => latestSample,
    subscribe(listener) {
      sampleListeners.add(listener);
      return () => sampleListeners.delete(listener);
    },
  };

  if (options.sampleIntervalMs > 0) {
    timers.push(
      setInterval(() => {
        tick += Math.round((options.sampleIntervalMs / 1000) * TICKS_PER_SECOND);
        latestSample = nextStatSample(latestSample, tick, records);
        for (const listener of sampleListeners) listener(latestSample);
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
          wallClock: new Date().toISOString(),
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
