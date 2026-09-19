/**
 * Revert-on-regression (ARCHITECTURE §3). After an evaluation epoch, compare the candidate's
 * deaths-based fitness against last-good's; if it is worse, the ratchet rolls the candidate back.
 * Pure decision function — the ratchet owns the epoch boundary and performs the revert.
 *
 * MINIMAL and deaths-based on purpose (ROADMAP P3): more deaths over the epoch, or mean survival
 * dropped past the margin. "No goal progress since change N" (ARCHITECTURE) is handled on the
 * `rethink` path by `stuck.ts`, not as a revert here — the full progress-aware fitness is P4.
 */

import { REGRESS_SURVIVAL_MARGIN } from "./constants.js";
import type { EpochFitness } from "./fitness.js";
import type { RevertTrigger } from "../memory/outcome-log-types.js";

export interface RegressionVerdict {
  readonly regressed: boolean;
  readonly trigger: RevertTrigger;
}

/**
 * Did `candidate` regress against `lastGood`? Regression = it died more times over the epoch, or its
 * mean survival fell more than `margin` below last-good's. When last-good has no measured survival
 * yet (no baseline), only the death-count signal applies.
 */
export function evaluateRegression(
  candidate: EpochFitness,
  lastGood: EpochFitness,
  margin: number = REGRESS_SURVIVAL_MARGIN,
): RegressionVerdict {
  const moreDeaths = candidate.deaths > lastGood.deaths;
  const survivalFloor = lastGood.meanSurvivalTicks * (1 - margin);
  const shorterLives =
    lastGood.meanSurvivalTicks > 0 && candidate.meanSurvivalTicks < survivalFloor;
  return { regressed: moreDeaths || shorterLives, trigger: "deaths_per_hour" };
}
