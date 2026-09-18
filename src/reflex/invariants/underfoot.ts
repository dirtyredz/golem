/**
 * HARD INVARIANT 2 — never remove the block underfoot. A `break` whose target is a voxel the
 * body is standing on is refused before it reaches the game. Pure geometry; fixed code (ADR-007).
 *
 * "Underfoot": with the feet at continuous `y`, the supporting voxel is `floor(y) - 1` when the
 * feet sit exactly on a voxel boundary. When the feet are INSIDE a voxel (a slab top, a step in
 * water) that voxel is the support too, so both it and the one below count. Horizontally the body
 * may straddle a voxel edge, so every column the footprint (half-width `FOOTPRINT`) touches is
 * underfoot.
 *
 * EvilEye caveat (BACKLOG): assumes gravity and diggable ground; a game with neither makes this
 * invariant harmless but pointless, not wrong.
 */

import type { Vec3 } from "../../adapter/index.js";

/** Half-width of the body's footprint in voxels (a 0.6-wide body → 0.3). */
export const FOOTPRINT = 0.3;

export function isUnderfoot(self: Vec3, block: Vec3): boolean {
  const feetY = Math.floor(self.y);
  const supportRows = Number.isInteger(self.y) ? [feetY - 1] : [feetY, feetY - 1];
  if (!supportRows.includes(block.y)) return false;
  const minX = Math.floor(self.x - FOOTPRINT);
  const maxX = Math.floor(self.x + FOOTPRINT);
  const minZ = Math.floor(self.z - FOOTPRINT);
  const maxZ = Math.floor(self.z + FOOTPRINT);
  return block.x >= minX && block.x <= maxX && block.z >= minZ && block.z <= maxZ;
}
