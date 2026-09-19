/**
 * The discrete candidate param-set presets the bandit chooses between (ROADMAP P4). Each is a
 * strategy archetype expressed as a `ReflexParamPatch` against the one typed schema
 * (`src/reflex/params.ts`); the ratchet composes each onto its last-good and clamps every value, so a
 * preset can never push a param out of range. These are the COARSE arms — the bandit finds the best
 * region, then `hillclimb.ts` refines the continuous values within it.
 *
 * Names are game-agnostic behaviour labels, not Minecraft words. Keep the set small (each arm needs
 * several trials to score) and let hill-climbing do the fine tuning.
 */

import type { ReflexParamPatch } from "../reflex/params.js";

export interface NamedCandidate {
  readonly id: string;
  readonly patch: ReflexParamPatch;
}

export const CANDIDATE_PRESETS: readonly NamedCandidate[] = Object.freeze([
  /** The schema defaults — the incumbent to beat. */
  { id: "baseline", patch: {} },
  /** Keep more distance, flee sooner, engage rarely: fewer deaths, less reach. */
  {
    id: "cautious",
    patch: { avoidRadius: 10, engageDistance: 3, fleeDamageThreshold: 4, fleeDistance: 18 },
  },
  /** Close the distance, tolerate more threats and damage before retreating. */
  {
    id: "bold",
    patch: { avoidRadius: 4, engageDistance: 6, engageMaxThreats: 2, retreatDamageBudget: 8 },
  },
  /** Faster scans and a shorter damage window: react to spikes at a higher cost. */
  {
    id: "twitchy",
    patch: { scanIntervalMs: 100, damageWindowMs: 1_500, fleeSingleHitThreshold: 5 },
  },
  /** Longer holds: commit to a reaction instead of flip-flopping between rules. */
  {
    id: "patient",
    patch: { fleeHoldMs: 8_000, avoidHoldMs: 3_000, engageHoldMs: 6_000 },
  },
]);

export const CANDIDATE_IDS: readonly string[] = Object.freeze(CANDIDATE_PRESETS.map((c) => c.id));

/** Look up a preset's patch by id, or `{}` (the baseline) if the id is unknown. */
export function candidatePatch(id: string): ReflexParamPatch {
  return CANDIDATE_PRESETS.find((c) => c.id === id)?.patch ?? {};
}
