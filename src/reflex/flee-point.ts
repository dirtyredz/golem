/**
 * Where to run to. Pure geometry shared by the flee / retreat / avoid rules: a point `distance`
 * voxels from `self`, directly away from the centroid of the given threat positions. With no
 * threat to run from, run backwards relative to the current facing (whatever hit us was probably
 * ahead); with no facing either, pick a fixed direction rather than stand still.
 */

import type { Orientation, Vec3 } from "../adapter/index.js";

export interface DamageWindowEntry {
  readonly at: number;
  readonly amount: number;
}

export function fleePoint(
  self: Vec3,
  threats: readonly Vec3[],
  distance: number,
  facing?: Orientation,
): Vec3 {
  let dx = 0;
  let dz = 0;
  if (threats.length > 0) {
    let cx = 0;
    let cz = 0;
    for (const t of threats) {
      cx += t.x;
      cz += t.z;
    }
    dx = self.x - cx / threats.length;
    dz = self.z - cz / threats.length;
  }
  if (Math.hypot(dx, dz) < 1e-6) {
    if (facing) {
      // The body's yaw convention: facing = (-sin yaw, 0, -cos yaw); "backwards" is the negation.
      dx = Math.sin(facing.yaw);
      dz = Math.cos(facing.yaw);
    } else {
      dx = 1;
      dz = 0;
    }
  }
  const len = Math.hypot(dx, dz);
  return { x: self.x + (dx / len) * distance, y: self.y, z: self.z + (dz / len) * distance };
}

/** Sum of damage inside `[now - windowMs, now]`, dropping older entries from the array in place. */
export function damageInWindow(
  entries: DamageWindowEntry[],
  now: number,
  windowMs: number,
): number {
  while (entries.length > 0 && entries[0]!.at < now - windowMs) entries.shift();
  let sum = 0;
  for (const e of entries) sum += e.amount;
  return sum;
}
