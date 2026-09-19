/**
 * The ratchet's named tunable constants, in ONE place (docs/GOTCHAS.md "Learning loop"). These are
 * the safety-valve and evaluation knobs — deliberately NOT in `reflex/params.ts`, which is the schema
 * the ratchet *mutates*; these govern the ratchet itself, which the agent may never mutate at runtime.
 *
 * All times are in game ticks (adapter time, ~20/s on the Minecraft rig) so evaluation is
 * deterministic and driven by the same clock the outcome log records, not wall time.
 */

/**
 * K — consecutive net-negative respawns that trip the death-spiral guard (ARCHITECTURE §3). At K,
 * the guard force-reverts every candidate and raises exactly one `rethink` to the planner. This is
 * the valve that stops an unattended run from burning the night and the token budget.
 */
export const DEATH_SPIRAL_K = 4;

/**
 * A life shorter than this (spawn → death, in ticks) is "net-negative" on its own — the agent died
 * before it could accomplish anything. ~10 s at 20 ticks/s. A life at or above the last-good mean
 * survival also counts as positive; see `spiral.ts`.
 */
export const NET_NEGATIVE_SURVIVAL_TICKS = 200;

/** How many respawns make up one evaluation epoch for revert-on-regression (`regression.ts`). */
export const EPOCH_RESPAWNS = 3;

/**
 * A candidate epoch regresses when its mean survival drops more than this fraction below last-good's
 * (or when it dies more times over the epoch). Minimal deaths-based signal; the full fitness function
 * is P4 (`src/optimizer/`).
 */
export const REGRESS_SURVIVAL_MARGIN = 0.25;

/**
 * No-progress / stuck detector (`stuck.ts`): this many consecutive decisions that keep the SAME goal
 * without a completing outcome → raise `rethink`. Catches the observed thrash (repeating one goal for
 * hundreds of decisions) that the death-based guard cannot see because the agent never dies.
 */
export const STUCK_SAME_GOAL_RUN = 6;

/**
 * …and this many authorings of the SAME skill id in the recent decision window → raise `rethink`.
 * Catches the other observed thrash: re-authoring one skill over and over (v1 → v2 → v3).
 */
export const STUCK_REAUTHOR_COUNT = 3;

/** How many recent decisions the re-author heuristic looks back over. */
export const STUCK_REAUTHOR_WINDOW = 8;
