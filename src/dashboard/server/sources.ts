/**
 * What the server reads FROM. Two sources, mirroring ARCHITECTURE §8b: the historical outcome
 * log and the live `stat_sample` lane. The sample implementation lives in `src/dashboard/sample/`;
 * a real one will tail `data/runtime/` (docs/BACKLOG.md). Routes depend on these interfaces only.
 */

import type { LogRecord } from "../model/envelope.js";
import type { StatSample } from "../model/live.js";

export type Unsubscribe = () => void;

export interface LogSource {
  /** Every record so far, ascending by `seq`. */
  snapshot(): readonly LogRecord[];
  /** Called for each record appended after the subscription. */
  subscribe(listener: (record: LogRecord) => void): Unsubscribe;
}

export interface StatSampleSource {
  /** The most recent sample, if any has been taken. */
  latest(): StatSample | undefined;
  subscribe(listener: (sample: StatSample) => void): Unsubscribe;
}

export interface DashboardSources {
  readonly log: LogSource;
  readonly stats: StatSampleSource;
  /** Release timers / file handles. */
  close(): void;
}
