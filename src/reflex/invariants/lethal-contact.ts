/**
 * HARD INVARIANT 1 — lethal contact: a block type tagged `lethal-contact` is IMPASSABLE, and a
 * block type tagged `harmful-contact` costs extra to cross. Fixed code (ADR-007): nothing at
 * runtime can loosen this — the tag store can only ADD tags, the param it reads (`hazardPenalty`)
 * only scales the soft penalty, and the impassable set has no knob at all.
 *
 * Two enforcement points, both derived from the same tags:
 * 1. `navigationCostsFrom` — the table pushed into the body's pathfinder, so every route (whoever
 *    asked for it) avoids the tagged voxels at reflex speed.
 * 2. `lethalContactViolation` — the guard's check on an explicit request to go INTO a tagged
 *    voxel, which the pathfinder cannot refuse on the agent's behalf (a `navigate` whose
 *    destination is the hazard itself).
 *
 * Game-agnostic: which `block_N` is lethal is learned (memory/hazard-learning.ts), never named.
 */

import type { BlockTypeId, NavigationCosts } from "../../adapter/index.js";
import type { TagReader } from "../../memory/tags.js";

export function navigationCostsFrom(tags: TagReader, hazardPenalty: number): NavigationCosts {
  const impassable = tags.idsWith("lethal-contact") as readonly BlockTypeId[];
  const lethal = new Set<string>(impassable);
  const penalties = (tags.idsWith("harmful-contact") as readonly BlockTypeId[])
    .filter((type) => !lethal.has(type))
    .map((type) => ({ type, cost: hazardPenalty }));
  return Object.freeze({
    impassable: Object.freeze(impassable),
    penalties: Object.freeze(penalties),
  });
}

/** True when the block type is one the agent must never occupy. */
export function isLethalContact(tags: TagReader, type: BlockTypeId | null): boolean {
  return type !== null && tags.has(type, "lethal-contact");
}
