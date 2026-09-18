/**
 * Navigation constraints — the PUSH side of "learned hazards reach the pathfinder" (ADR-005,
 * ADR-020).
 *
 * The agent tells the body which opaque block types it refuses to step into and which it will
 * only cross at a price. The body keeps the table and honours it on EVERY `navigate` (and on the
 * pursuit inside `attack`), whoever issued the action — so a skill or the planner cannot forget to
 * pass it. The agent never says why; it only says which `block_N`. That is what lets "never path
 * into lava" be expressed as "never path into a block tagged lethal-contact" without the body ever
 * telling the agent what lava is.
 *
 * Plain JSON, no names: this crosses the wire to an in-engine harness unchanged.
 */

import type { BlockTypeId } from "./ids.js";

export interface NavigationPenalty {
  readonly type: BlockTypeId;
  /** Extra path cost for stepping into a voxel of this type (1 ≈ one ordinary step). */
  readonly cost: number;
}

export interface NavigationCosts {
  /** Block types the body must never path into or through. */
  readonly impassable: readonly BlockTypeId[];
  /** Block types the body may cross, at a price. */
  readonly penalties: readonly NavigationPenalty[];
}

export const EMPTY_NAVIGATION_COSTS: NavigationCosts = Object.freeze({
  impassable: Object.freeze([]),
  penalties: Object.freeze([]),
});
