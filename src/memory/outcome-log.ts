/**
 * The episodic outcome log — the append-only record of everything the agent does, on disk under
 * `<dataDir>/<worldId>/outcome-log.jsonl`. One JSON record per line; the log is never rewritten,
 * only appended.
 *
 * This schema is a CONTRACT, not an implementation detail: the ratchet (P3), the optimizer (P4),
 * the probe (P5), retrieval (below), and the observability dashboard (P7) all read it, and the
 * dashboard's `model/` types mirror this envelope + `kind` union (docs/ARCHITECTURE.md §8b,
 * docs/BACKLOG.md "Dashboard emissions"). Every record shares one envelope and a discriminated
 * `kind`; every payload is opaque ids, numbers, and the agent's own relabeled words only.
 *
 * "Never loaded wholesale into a prompt" (docs/GOTCHAS.md): retrieval returns a bounded top-K, and
 * reflection (P4) will compact old windows into lessons and drop the raw records. Kept in memory
 * for retrieval and the dashboard's live tail; that is not the prompt.
 */

import { appendFile, mkdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import type { CauseId, FailureReason, StatReading } from "../adapter/index.js";
import type { DamageSource } from "../adapter/index.js";

/** The common envelope every record carries. */
export interface LogEnvelope {
  /** Monotonic append index, stable across restarts (the log is append-only). */
  readonly seq: number;
  /** Game tick at the moment the record was produced (adapter time), for lining up with events. */
  readonly tick: number;
  /** ISO timestamp, for cost / throughput over real time. */
  readonly wallClock: string;
}

/** Which planner trigger produced a decision (docs/ARCHITECTURE.md §2 layer 1). */
export type DecisionTrigger = "bootstrap" | "goal_reached" | "goal_failed" | "novel" | "periodic";

/** How a decision resolved its skill: an existing one selected, or a new one authored. */
export type SkillChoice =
  | { readonly mode: "selected"; readonly id: string }
  | { readonly mode: "authored"; readonly id: string };

/** Per-call token accounting — the source for the dashboard's cost stat (docs/BACKLOG.md). */
export interface TokenUsage {
  readonly input: number;
  readonly output: number;
  /** Input tokens served from the prompt cache (a subset of what a naive count would bill). */
  readonly cached: number;
}

/** A planner call. Feeds the Decisions and Stats panels. */
export interface DecisionPayload {
  readonly trigger: DecisionTrigger;
  /** Whether this was routed to the hard-moment model. */
  readonly hard: boolean;
  /** The model id actually used. */
  readonly model: string;
  /** The goal the planner chose, in its own opaque words. */
  readonly goal: string;
  /** The "why" the planner reasoned out — opaque, no game text. */
  readonly rationale: string;
  /** The skill selected or authored, or null if the call produced neither. */
  readonly skill: SkillChoice | null;
  readonly tokens: TokenUsage;
  readonly costUsd: number;
}

/** One skill execution. Feeds the Decisions and Logs panels. */
export interface SkillRunPayload {
  readonly skillId: string;
  /** The invocation arguments, verbatim JSON. */
  readonly args: unknown;
  readonly outcome: "done" | "failed" | "cancelled";
  /** Why it did not complete, when it did not. */
  readonly reason?: FailureReason | string;
  /** How many author→run→repair attempts preceded this outcome (0 = first try). */
  readonly retries: number;
  readonly durationMs: number;
}

/** A distilled lesson, mirrored into the log when it is recorded. Feeds the Logs panel. */
export interface LessonPayload {
  readonly lessonId: string;
  /** The distilled claim, opaque text (`entity_7 explodes at range < 3`). */
  readonly text: string;
  /** The closed `seq` range of episodes it was distilled from. */
  readonly sourceWindow: { readonly fromSeq: number; readonly toSeq: number };
  readonly confidence: number;
  /** The lesson id this one replaces, if any. */
  readonly supersedes?: string;
}

/** A machine-readable discovery datapoint (probe, P5). Feeds the Stats panel. */
export interface DiscoveryPayload {
  readonly category: string;
  readonly discovered: number;
  readonly total: number;
  readonly firstTick: number;
  readonly deathsToDiscover: number;
}

/** Death, mirrored from the adapter event so the log is self-contained. */
export interface DiedPayload {
  readonly position: { readonly x: number; readonly y: number; readonly z: number };
  readonly cause: CauseId | null;
  readonly source: DamageSource;
  readonly statsAtDeath: readonly StatReading[];
}

/** Respawn, mirrored from the adapter event. */
export interface RespawnedPayload {
  readonly position: { readonly x: number; readonly y: number; readonly z: number };
}

/** The discriminated record union. Adding a kind here is the one place the schema grows. */
export type OutcomeRecord =
  | (LogEnvelope & { readonly kind: "decision"; readonly payload: DecisionPayload })
  | (LogEnvelope & { readonly kind: "skill_run"; readonly payload: SkillRunPayload })
  | (LogEnvelope & { readonly kind: "lesson"; readonly payload: LessonPayload })
  | (LogEnvelope & { readonly kind: "discovery"; readonly payload: DiscoveryPayload })
  | (LogEnvelope & { readonly kind: "died"; readonly payload: DiedPayload })
  | (LogEnvelope & { readonly kind: "respawned"; readonly payload: RespawnedPayload });

export type OutcomeKind = OutcomeRecord["kind"];

/** Map a kind to its payload type, so `append` is type-checked per kind. */
export type PayloadOf<K extends OutcomeKind> = Extract<OutcomeRecord, { kind: K }>["payload"];

export interface OutcomeLog {
  /** Append one record; assigns `seq` and `wallClock`. Returns the stored record. */
  append<K extends OutcomeKind>(
    kind: K,
    payload: PayloadOf<K>,
    tick: number,
  ): Extract<OutcomeRecord, { kind: K }>;
  /** The most recent `n` records, oldest-first. */
  recent(n: number): readonly OutcomeRecord[];
  /** Every record of one kind, oldest-first. */
  ofKind<K extends OutcomeKind>(kind: K): readonly Extract<OutcomeRecord, { kind: K }>[];
  /** Every record, oldest-first. */
  all(): readonly OutcomeRecord[];
  /** Write everything appended since the last flush; append-only, never rewrites. */
  flush(): Promise<void>;
}

export interface OutcomeLogOptions {
  readonly dataDir: string;
  readonly worldId: string;
}

function isEnvelope(value: unknown): value is OutcomeRecord {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v["seq"] === "number" &&
    typeof v["tick"] === "number" &&
    typeof v["wallClock"] === "string" &&
    typeof v["kind"] === "string" &&
    "payload" in v
  );
}

export async function openOutcomeLog(options: OutcomeLogOptions): Promise<OutcomeLog> {
  const filePath = join(options.dataDir, options.worldId, "outcome-log.jsonl");
  const records: OutcomeRecord[] = [];

  try {
    const text = await readFile(filePath, "utf8");
    for (const line of text.split("\n")) {
      const trimmed = line.trim();
      if (trimmed === "") continue;
      const parsed: unknown = JSON.parse(trimmed);
      if (isEnvelope(parsed)) records.push(parsed);
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }

  let nextSeq = records.length === 0 ? 0 : records[records.length - 1]!.seq + 1;
  let flushedCount = records.length;

  return {
    append<K extends OutcomeKind>(kind: K, payload: PayloadOf<K>, tick: number) {
      const record = {
        seq: nextSeq++,
        tick,
        wallClock: new Date().toISOString(),
        kind,
        payload,
      } as Extract<OutcomeRecord, { kind: K }>;
      records.push(record);
      return record;
    },
    recent(n: number): readonly OutcomeRecord[] {
      return n <= 0 ? [] : records.slice(-n);
    },
    ofKind<K extends OutcomeKind>(kind: K): readonly Extract<OutcomeRecord, { kind: K }>[] {
      return records.filter((r): r is Extract<OutcomeRecord, { kind: K }> => r.kind === kind);
    },
    all(): readonly OutcomeRecord[] {
      return records;
    },
    async flush(): Promise<void> {
      if (flushedCount >= records.length) return;
      const pending = records.slice(flushedCount);
      const lines = pending.map((r) => JSON.stringify(r)).join("\n") + "\n";
      await mkdir(dirname(filePath), { recursive: true });
      await appendFile(filePath, lines, "utf8");
      flushedCount = records.length;
    },
  };
}
