/**
 * Coordinate-ascent hill-climbing over the continuous reflex params (ROADMAP P4). Once the bandit has
 * found the best discrete preset region (`bandit.ts`), this refines one param at a time: perturb a key
 * by its schema `step`, keep the change if the epoch's fitness improved, otherwise try the other
 * direction, otherwise move on to the next key. It is the cheap continuous search ADR-015 and the
 * `src/optimizer` README call for; evolutionary search is deferred (the dimension count doesn't yet
 * justify it — docs/BACKLOG.md).
 *
 * PURE functions over a small serialisable `HillClimbState`, so the optimizer can persist and resume a
 * climb across restarts. `propose` is deterministic given the state, so `report` reconstructs exactly
 * the candidate it is scoring — no transient "last proposed" field to lose on a crash. Every candidate
 * goes through `applyParamPatch`, so it is always in-schema and clamped.
 */

import {
  applyParamPatch,
  REFLEX_PARAM_KEYS,
  REFLEX_PARAM_SCHEMA,
  type ReflexParamPatch,
  type ReflexParams,
} from "../reflex/params.js";

export interface HillClimbState {
  /** Best param set found so far — the point every perturbation is measured against. */
  readonly best: ReflexParams;
  /** The fitness score of `best` (the bar a perturbation must beat to be accepted). */
  readonly bestScore: number;
  /** Which key is currently being probed (mod the key count — the climb cycles the keys). */
  readonly keyIndex: number;
  /** Which way the current key is being perturbed. */
  readonly direction: 1 | -1;
}

export function initHillClimb(base: ReflexParams, baseScore = 0): HillClimbState {
  return { best: base, bestScore: baseScore, keyIndex: 0, direction: 1 };
}

function keyAt(index: number): keyof ReflexParams {
  return REFLEX_PARAM_KEYS[index % REFLEX_PARAM_KEYS.length]!;
}

/** The candidate to trial next: `best` with one key stepped in the current direction (clamped). */
export function proposeHillClimb(state: HillClimbState): {
  readonly patch: ReflexParamPatch;
  readonly params: ReflexParams;
} {
  const key = keyAt(state.keyIndex);
  const step = REFLEX_PARAM_SCHEMA[key].step * state.direction;
  const patch: ReflexParamPatch = { [key]: state.best[key] + step };
  return { patch, params: applyParamPatch(state.best, patch) };
}

/**
 * Fold the trialed candidate's score into the climb. Improvement → adopt the candidate and keep
 * climbing the same key the same way. No improvement → try the opposite direction, then advance to the
 * next key. Deterministic; returns the next state.
 */
export function reportHillClimb(state: HillClimbState, score: number): HillClimbState {
  const candidate = proposeHillClimb(state).params;
  if (score > state.bestScore) {
    return {
      best: candidate,
      bestScore: score,
      keyIndex: state.keyIndex,
      direction: state.direction,
    };
  }
  if (state.direction === 1) {
    return {
      best: state.best,
      bestScore: state.bestScore,
      keyIndex: state.keyIndex,
      direction: -1,
    };
  }
  return {
    best: state.best,
    bestScore: state.bestScore,
    keyIndex: state.keyIndex + 1,
    direction: 1,
  };
}
