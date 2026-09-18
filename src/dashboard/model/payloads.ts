/**
 * Per-kind payload bodies for the outcome-log records (ARCHITECTURE §8b table). Each payload is
 * owned by the module named in its doc comment; the dashboard only reads them.
 *
 * Shaping choices the docs left open are marked ASSUMPTION and listed in docs/BACKLOG.md under
 * "Dashboard emissions" for the owning module to confirm or overrule.
 */

import type { AdapterEvent, FailureReason, ItemTypeId } from "../../adapter/index.js";

/** Why the planner was called. */
export type DecisionTrigger = "goal_reached" | "goal_failed" | "novel" | "periodic";

/** The triggers in display order — the Decisions panel's trigger filter iterates this. */
export const DECISION_TRIGGERS: readonly DecisionTrigger[] = [
  "goal_reached",
  "goal_failed",
  "novel",
  "periodic",
];

/** Emitted by `src/planner/`, one per LLM call. Feeds Decisions + Stats (cost burn). */
export interface DecisionPayload {
  readonly trigger: DecisionTrigger;
  readonly model: string;
  /** The goal chosen, in the agent's own (opaque) words. */
  readonly goal: string;
  /** The "why" — the planner's rationale, opaque ids and learned labels only. */
  readonly rationale: string;
  /** ASSUMPTION: selected-vs-authored is a mode flag on one field, not two optional fields. */
  readonly skill: { readonly mode: "selected" | "authored"; readonly id: string };
  readonly tokens: { readonly input: number; readonly output: number; readonly cached: number };
  readonly costUsd: number;
}

export type SkillOutcome = "done" | "failed" | "cancelled";

/** Emitted by `src/skills/` executor per run. Feeds Decisions + Logs. */
export interface SkillRunPayload {
  readonly skillId: string;
  /** ASSUMPTION: args are the JSON the skill was invoked with, verbatim. */
  readonly args: Readonly<Record<string, unknown>>;
  readonly outcome: SkillOutcome;
  /** Present when `outcome` is `failed`. */
  readonly reason?: FailureReason;
  readonly retries: number;
  readonly durationMs: number;
}

export type RevertTrigger = "deaths_per_hour" | "no_progress_since" | "death_spiral";

/** Emitted by `src/learning/` when the ratchet rolls back. Feeds Decisions + Logs. */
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

/** Emitted by `src/memory/` reflection. Feeds Logs. */
export interface LessonPayload {
  readonly lessonId: string;
  /** Distilled text in the agent's opaque vocabulary. */
  readonly text: string;
  /** ASSUMPTION: the source window is a closed `seq` range in this same log. */
  readonly sourceWindow: { readonly fromSeq: number; readonly toSeq: number };
  /** 0..1 */
  readonly confidence: number;
  readonly supersedes?: string;
}

/** The adapter's own `died` / `respawned` events, mirrored into the log unchanged. */
export type DiedPayload = Extract<AdapterEvent, { readonly kind: "died" }>;
export type RespawnedPayload = Extract<AdapterEvent, { readonly kind: "respawned" }>;

/** Emitted by `src/probe/` (structured, not the prose report). Feeds Stats. */
export interface DiscoveryPayload {
  /** ASSUMPTION: a free-form category name owned by the probe (e.g. "hazards", "recipes"). */
  readonly category: string;
  readonly discovered: number;
  readonly total: number;
  /** `null` until the first discovery in this category. */
  readonly firstDiscoveryTick: number | null;
  /** `null` when the category has not required a death to discover anything. */
  readonly deathsToDiscover: number | null;
}

/** Emitted by `src/optimizer/` per epoch — ADR-015's utility made visible. Feeds Stats. */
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

/** A resource count as it appears in a live sample. */
export interface ResourceCount {
  readonly item: ItemTypeId;
  readonly count: number;
}
