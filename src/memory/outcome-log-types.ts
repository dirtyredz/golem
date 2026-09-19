/**
 * The episodic outcome log's SCHEMA — the record envelope, the discriminated `kind` union, and each
 * per-kind payload. This is a CONTRACT, split out of `outcome-log.ts` (the file I/O) so it carries
 * no runtime dependency: the ratchet (P3), the optimizer (P4), the probe (P5), retrieval, and the
 * observability dashboard (P7, `src/dashboard/model/`) all read these types, and the dashboard — a
 * browser bundle with no `node` lib — imports the contract from here without dragging in `node:fs`.
 *
 * Every record shares one envelope and a discriminated `kind`; every payload is opaque ids, numbers,
 * and the agent's own relabeled words only.
 */

import type { CauseId, DamageSource, FailureReason, StatReading } from "../adapter/index.js";

/** The common envelope every record carries. */
export interface LogEnvelope {
  /** Monotonic append index, stable across restarts (the log is append-only). */
  readonly seq: number;
  /** Game tick at the moment the record was produced (adapter time), for lining up with events. */
  readonly tick: number;
  /** ISO timestamp, for cost / throughput over real time. */
  readonly wallClock: string;
}

/**
 * Which planner trigger produced a decision (docs/ARCHITECTURE.md §2 layer 1). `rethink` is raised
 * by the learning ratchet (P3, `src/learning/`): the death-spiral guard or the no-progress detector
 * forces the planner to reconsider its approach instead of repeating a failing one.
 */
export type DecisionTrigger =
  "bootstrap" | "goal_reached" | "goal_failed" | "novel" | "periodic" | "rethink";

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

/** What the ratchet rolled back (skill file or reflex param set). Opaque ids only. */
export type RevertSubject =
  | { readonly kind: "skill"; readonly id: string }
  | { readonly kind: "param_set"; readonly id: string };

/** Why the ratchet reverted (P3, `src/learning/`). */
export type RevertTrigger = "deaths_per_hour" | "no_progress_since" | "death_spiral";

/**
 * A ratchet revert (P3, `src/learning/`). Emitted when a candidate is rolled back to last-good —
 * either because an evaluation epoch regressed, or because the death-spiral guard fired. Feeds the
 * dashboard's Decisions + Logs panels (the reverts view). Versions are opaque strings the ratchet
 * mints; `fitnessBefore`/`After` are the deaths-based epoch scores (higher = better).
 */
export interface RevertPayload {
  readonly subject: RevertSubject;
  readonly fromVersion: string;
  readonly toVersion: string;
  readonly trigger: RevertTrigger;
  readonly fitnessBefore: number;
  readonly fitnessAfter: number;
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
  | (LogEnvelope & { readonly kind: "revert"; readonly payload: RevertPayload })
  | (LogEnvelope & { readonly kind: "discovery"; readonly payload: DiscoveryPayload })
  | (LogEnvelope & { readonly kind: "died"; readonly payload: DiedPayload })
  | (LogEnvelope & { readonly kind: "respawned"; readonly payload: RespawnedPayload });

export type OutcomeKind = OutcomeRecord["kind"];

/** Map a kind to its payload type, so `append` is type-checked per kind. */
export type PayloadOf<K extends OutcomeKind> = Extract<OutcomeRecord, { kind: K }>["payload"];
