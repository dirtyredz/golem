/**
 * The dashboard's CONTRACT MIRROR of the episodic outcome log (ARCHITECTURE §8b).
 *
 * RECONCILED to the real log: the payloads for every kind the real log defines are imported from
 * `src/memory/outcome-log.ts` (via `./payloads.js`), so a record parsed off George's on-disk
 * `outcome-log.jsonl` is exactly a `LogRecord` here — no parallel format. This generic envelope
 * wrapper adds only the reader-side convenience of a per-kind `LogEnvelope<K, P>` (the `seq` is also
 * the SSE event id). `revert` and `throughput` remain dashboard-forward (the real log does not emit
 * them yet, P3/P4 — see `./payloads.js`); they simply never appear in real data.
 *
 * All payloads carry OPAQUE IDs only. Real names enter the dashboard solely through the
 * ground-truth join (`src/dashboard/groundtruth/`).
 */

import type {
  DecisionPayload,
  DiedPayload,
  DiscoveryPayload,
  LessonPayload,
  RespawnedPayload,
  RevertPayload,
  SkillRunPayload,
  ThroughputPayload,
} from "./payloads.js";

/** The envelope every outcome-log record shares. */
export interface LogEnvelope<K extends string, P> {
  /** Monotonic append index — the log is append-only, so this is also the SSE event id. */
  readonly seq: number;
  /** Game tick (adapter time), for lining up with adapter events. */
  readonly tick: number;
  /** ISO-8601 timestamp, for cost / throughput over real time. */
  readonly wallClock: string;
  readonly kind: K;
  readonly payload: P;
}

export type DecisionRecord = LogEnvelope<"decision", DecisionPayload>;
export type SkillRunRecord = LogEnvelope<"skill_run", SkillRunPayload>;
export type RevertRecord = LogEnvelope<"revert", RevertPayload>;
export type LessonRecord = LogEnvelope<"lesson", LessonPayload>;
export type DiedRecord = LogEnvelope<"died", DiedPayload>;
export type RespawnedRecord = LogEnvelope<"respawned", RespawnedPayload>;
export type DiscoveryRecord = LogEnvelope<"discovery", DiscoveryPayload>;
export type ThroughputRecord = LogEnvelope<"throughput", ThroughputPayload>;

/** The discriminated union the panels consume. */
export type LogRecord =
  | DecisionRecord
  | SkillRunRecord
  | RevertRecord
  | LessonRecord
  | DiedRecord
  | RespawnedRecord
  | DiscoveryRecord
  | ThroughputRecord;

export type LogRecordKind = LogRecord["kind"];

export const LOG_RECORD_KINDS: readonly LogRecordKind[] = [
  "decision",
  "skill_run",
  "revert",
  "lesson",
  "died",
  "respawned",
  "discovery",
  "throughput",
];
