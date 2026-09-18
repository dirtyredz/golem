/**
 * Per-kind payload bodies for the outcome-log records (ARCHITECTURE §8b table). Each payload is
 * owned by the module named in its doc comment; the dashboard only reads them.
 *
 * RECONCILED to the real log (STRUCTURE.md: the mirror is reconciled to the real types when they
 * land, never the reverse). The kinds the real log already defines — `decision`, `skill_run`,
 * `lesson`, `discovery`, `died`, `respawned` — are IMPORTED from `src/memory/outcome-log-types.ts`
 * (the pure-types contract) and re-exported here, so the dashboard consumes exactly what the agent
 * emits and the two cannot drift.
 * Only `revert` (P3, `src/learning/`) and `throughput` (P4, `src/optimizer/`) are still local: the
 * real log does not define those kinds yet, so the dashboard carries them ahead as its own forward
 * shape until the owning module lands them (docs/BACKLOG.md "Dashboard emissions"). `ResourceCount`
 * is the dashboard live lane's own type (`live.ts`), not an outcome-log payload.
 *
 * All payloads carry OPAQUE IDs only. Real names enter the dashboard solely through the
 * ground-truth join (`src/dashboard/groundtruth/`).
 */

import type { ItemTypeId } from "../../adapter/index.js";

// The real, agent-emitted payload types — the source of truth (the pure-types contract, which
// carries no node runtime deps so the browser bundle can import it). Re-exported unchanged.
export type {
  DecisionPayload,
  DecisionTrigger,
  DiedPayload,
  DiscoveryPayload,
  LessonPayload,
  RespawnedPayload,
  SkillChoice,
  SkillRunPayload,
} from "../../memory/outcome-log-types.js";

import type { DecisionTrigger, SkillRunPayload } from "../../memory/outcome-log-types.js";

/** The triggers in display order — the Decisions panel's trigger filter iterates this. */
export const DECISION_TRIGGERS: readonly DecisionTrigger[] = [
  "bootstrap",
  "goal_reached",
  "goal_failed",
  "novel",
  "periodic",
];

/** The skill-run outcomes, for reference by the client. */
export type SkillOutcome = SkillRunPayload["outcome"];

export type RevertTrigger = "deaths_per_hour" | "no_progress_since" | "death_spiral";

/**
 * DASHBOARD-FORWARD: `src/learning/` will emit this when the ratchet rolls back (P3); the real
 * outcome log does not define a `revert` kind yet. Feeds Decisions + Logs.
 */
export interface RevertPayload {
  readonly subject:
    | { readonly kind: "skill"; readonly id: string }
    | { readonly kind: "param_set"; readonly id: string };
  /** ASSUMPTION: versions are opaque strings (the ratchet decides their form). */
  readonly fromVersion: string;
  readonly toVersion: string;
  readonly trigger: RevertTrigger;
  readonly fitnessBefore: number;
  readonly fitnessAfter: number;
}

/**
 * DASHBOARD-FORWARD: `src/optimizer/` will emit this per epoch — ADR-015's utility made visible
 * (P4); the real outcome log does not define a `throughput` kind yet. Feeds Stats.
 */
export interface ThroughputPayload {
  readonly epoch: number;
  /** (progress × novelty) ÷ (time × effort). */
  readonly progressPerEffort: number;
  /** ASSUMPTION: the four terms of the ratio, with effort broken into its three inputs. */
  readonly terms: {
    readonly progress: number;
    readonly novelty: number;
    readonly timeMs: number;
    readonly effort: {
      readonly wallMs: number;
      readonly costUsd: number;
      readonly actions: number;
    };
  };
}

/** A resource count as it appears in a live sample (dashboard live lane, `live.ts`). */
export interface ResourceCount {
  readonly item: ItemTypeId;
  readonly count: number;
}
