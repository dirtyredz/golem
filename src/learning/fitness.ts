/**
 * The MINIMAL deaths-based fitness the ratchet evaluates a candidate epoch with (ROADMAP P3). It is
 * derived from the episodic outcome log — the `died`/`respawned` records — so the ratchet, the
 * optimizer (P4), and the probe all read one honest source. This is deliberately small: survival
 * time and death count only. The full fitness function (progress, novelty, resource delta,
 * progress-per-effort) is P4's optimizer, not this.
 *
 * Time is measured in game ticks (adapter time), the same clock the log envelopes carry.
 */

import type { OutcomeRecord } from "../memory/outcome-log-types.js";

/** One life: from a spawn (respawn, or the window's start) to the death that ended it. */
export interface LifeSummary {
  readonly spawnTick: number;
  readonly deathTick: number;
  /** `deathTick - spawnTick`, floored at 0. Longer is better. */
  readonly survivalTicks: number;
}

/** The deaths-based fitness of a window of play. Higher `meanSurvivalTicks` / fewer deaths is fitter. */
export interface EpochFitness {
  readonly deaths: number;
  readonly totalSurvivalTicks: number;
  readonly meanSurvivalTicks: number;
  readonly lives: readonly LifeSummary[];
}

export const EMPTY_FITNESS: EpochFitness = Object.freeze({
  deaths: 0,
  totalSurvivalTicks: 0,
  meanSurvivalTicks: 0,
  lives: Object.freeze([]),
});

/**
 * Pair `respawned` → `died` records in a window into lives. A `died` with no preceding spawn in the
 * window has its life measured from the window's first tick (the log carries no `session` record, so
 * the first life's true start may predate the window — an accepted underestimate, documented).
 */
export function summariseLives(
  records: readonly OutcomeRecord[],
  sinceSeq = 0,
): readonly LifeSummary[] {
  const lives: LifeSummary[] = [];
  let lifeStart: number | null = null;
  for (const record of records) {
    if (record.seq < sinceSeq) continue;
    if (lifeStart === null) lifeStart = record.tick;
    if (record.kind === "respawned") {
      lifeStart = record.tick;
    } else if (record.kind === "died") {
      const start = lifeStart ?? record.tick;
      lives.push({
        spawnTick: start,
        deathTick: record.tick,
        survivalTicks: Math.max(0, record.tick - start),
      });
      lifeStart = null;
    }
  }
  return lives;
}

/** Fold a list of lives into the deaths-based fitness. */
export function fitnessFromLives(lives: readonly LifeSummary[]): EpochFitness {
  if (lives.length === 0) return EMPTY_FITNESS;
  const totalSurvivalTicks = lives.reduce((sum, l) => sum + l.survivalTicks, 0);
  return {
    deaths: lives.length,
    totalSurvivalTicks,
    meanSurvivalTicks: totalSurvivalTicks / lives.length,
    lives,
  };
}

/** Fitness of the outcome-log window from `sinceSeq` onward — the ratchet's epoch evaluation input. */
export function fitnessFromRecords(records: readonly OutcomeRecord[], sinceSeq = 0): EpochFitness {
  return fitnessFromLives(summariseLives(records, sinceSeq));
}
