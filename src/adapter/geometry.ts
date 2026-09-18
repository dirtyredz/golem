/**
 * Geometry shared by observations and actions. Plain JSON data — this crosses the wire to an
 * out-of-process implementation unchanged.
 *
 * Conventions: right-handed, `y` is up, world units are the game's own (a voxel edge is 1). Block
 * positions are integer corners; entity positions are continuous.
 */

export interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** Integer voxel coordinate. */
export type BlockPos = Vec3;

/** Facing, in radians. `yaw` around +y; `pitch` positive looks down. */
export interface Orientation {
  readonly yaw: number;
  readonly pitch: number;
}

/** A face of a voxel, for `place` and `interact`. */
export type BlockFace = "+x" | "-x" | "+y" | "-y" | "+z" | "-z";

/** Axis-aligned box centred on the observer, in half-extents (voxels). */
export interface LocalVolume {
  readonly halfX: number;
  readonly halfY: number;
  readonly halfZ: number;
}
