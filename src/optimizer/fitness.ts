/**
 * The optimizer's FULL fitness function (ROADMAP P4, ADR-015). It formalises the progress-per-effort
 * utility the whole agent is driven by — `maximise (progress × novelty) ÷ (time × effort)` — over the
 * episodic outcome log, so the optimizer's search has a real gradient instead of P3's minimal
 * deaths-only signal (`src/learning/fitness.ts`, which this reuses for the survival/deaths half).
 *
 * It is a PURE read over `OutcomeRecord[]` — no clock, no game, no LLM, opaque ids only. The single
 * property that matters: an agent that **stands still in a hole** must score near zero. Standing still
 * survives (deaths ≈ 0) but accomplishes nothing (no skills complete, no lessons, one repeated goal),
 * so `progress × novelty ≈ 0` and the score collapses regardless of how long it stays alive. Grinding
 * one action forever is punished the same way: high effort, low novelty. This is the ADR-015 guardrail
 * — the target is progress-per-effort, never effort-minimisation (idleness), and never survival alone
 * (the death-in-a-hole degenerate the naive deaths-based fitness would happily reward).
 *
 * Time is wall-clock seconds (the log's `wallClock`) for the per-hour rates the cost model needs;
 * survival is game ticks (the log's `tick`), matching `src/learning/fitness.ts`.
 */

import { summariseLives } from "../learning/fitness.js";
import type { OutcomeRecord } from "../memory/outcome-log-types.js";

/** Weights and guards, in one place so the shape is inspectable and tunable (docs/BACKLOG.md P4). */
export const FITNESS_WEIGHTS = Object.freeze({
  /** A completed skill run is the clearest unit of accomplishment. */
  skillDone: 3,
  /** A distilled lesson is knowledge gained — progress even when nothing was "done". */
  lesson: 2,
  /** A decision that fired because a goal was reached: a milestone the loop recognised. */
  goalReached: 2,
  /** Effort: each planner call spends tokens; 1000 tokens ≈ one effort unit. */
  tokensPerEffortUnit: 1_000,
  /** Effort: each skill execution is an action taken in the world. */
  actionEffort: 1,
  /** Effort: each wall-clock minute of run time. */
  wallMinuteEffort: 1,
  /** Deaths-per-hour sensitivity of the survival gate: score ×= 1/(1 + deathsPerHour × this). */
  deathRateSensitivity: 0.5,
  /** Guards against divide-by-zero without letting a near-empty window score high. */
  epsilon: 1,
});

/** The optimizer's fitness of a window of play. `score` is the scalar the search maximises. */
export interface OptimizerFitness {
  readonly deaths: number;
  readonly totalSurvivalTicks: number;
  readonly meanSurvivalTicks: number;
  readonly deathsPerHour: number;
  /** Accomplishment: completed skills + lessons + goals reached (ADR-015 "progress"). */
  readonly progress: number;
  /** Breadth: distinct goals pursued + distinct skills exercised + lessons (ADR-015 "novelty"). */
  readonly novelty: number;
  /** Cost: wall-minutes + tokens + actions (ADR-015 "time × effort", folded into one term). */
  readonly effort: number;
  /** `(progress × novelty) ÷ (effort + ε)` — the raw progress-per-effort utility. */
  readonly progressPerEffort: number;
  /** `progressPerEffort` gated by the survival term, the value the search maximises. */
  readonly score: number;
  readonly decisions: number;
  readonly skillsDone: number;
  readonly lessons: number;
  readonly wallSeconds: number;
}

export const EMPTY_OPTIMIZER_FITNESS: OptimizerFitness = Object.freeze({
  deaths: 0,
  totalSurvivalTicks: 0,
  meanSurvivalTicks: 0,
  deathsPerHour: 0,
  progress: 0,
  novelty: 0,
  effort: 0,
  progressPerEffort: 0,
  score: 0,
  decisions: 0,
  skillsDone: 0,
  lessons: 0,
  wallSeconds: 0,
});

function wallSecondsOf(window: readonly OutcomeRecord[]): number {
  if (window.length < 2) return 0;
  const first = Date.parse(window[0]!.wallClock);
  const last = Date.parse(window[window.length - 1]!.wallClock);
  if (Number.isNaN(first) || Number.isNaN(last)) return 0;
  return Math.max(0, (last - first) / 1_000);
}

/**
 * Fitness of the outcome-log window from `sinceSeq` onward — the optimizer's epoch reward. Pure and
 * deterministic in every dimension.
 */
export function optimizerFitness(
  records: readonly OutcomeRecord[],
  sinceSeq = 0,
): OptimizerFitness {
  const window = records.filter((r) => r.seq >= sinceSeq);
  if (window.length === 0) return EMPTY_OPTIMIZER_FITNESS;

  const lives = summariseLives(window, sinceSeq);
  const totalSurvivalTicks = lives.reduce((sum, l) => sum + l.survivalTicks, 0);
  const deaths = lives.length;
  const meanSurvivalTicks = deaths === 0 ? 0 : totalSurvivalTicks / deaths;

  const w = FITNESS_WEIGHTS;
  const wallSeconds = wallSecondsOf(window);
  const deathsPerHour = deaths / Math.max(wallSeconds / 3_600, w.epsilon / 3_600);

  let decisions = 0;
  let tokens = 0;
  let goalsReached = 0;
  let actions = 0;
  let skillsDone = 0;
  let lessons = 0;
  const goals = new Set<string>();
  const skills = new Set<string>();

  for (const record of window) {
    switch (record.kind) {
      case "decision":
        decisions += 1;
        tokens += record.payload.tokens.input + record.payload.tokens.output;
        if (record.payload.trigger === "goal_reached") goalsReached += 1;
        goals.add(record.payload.goal);
        break;
      case "skill_run":
        actions += 1;
        if (record.payload.outcome === "done") skillsDone += 1;
        skills.add(record.payload.skillId);
        break;
      case "lesson":
        lessons += 1;
        break;
      default:
        break;
    }
  }

  const progress = skillsDone * w.skillDone + lessons * w.lesson + goalsReached * w.goalReached;
  const novelty = goals.size + skills.size + lessons;
  const effort =
    (wallSeconds / 60) * w.wallMinuteEffort +
    tokens / w.tokensPerEffortUnit +
    actions * w.actionEffort;

  const progressPerEffort = (progress * novelty) / (effort + w.epsilon);
  const survivalGate = 1 / (1 + deathsPerHour * w.deathRateSensitivity);
  const score = progressPerEffort * survivalGate;

  return {
    deaths,
    totalSurvivalTicks,
    meanSurvivalTicks,
    deathsPerHour,
    progress,
    novelty,
    effort,
    progressPerEffort,
    score,
    decisions,
    skillsDone,
    lessons,
    wallSeconds,
  };
}
