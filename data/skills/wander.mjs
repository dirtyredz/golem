// BOOTSTRAP skill (hand-written, interface-level only — no game knowledge, ADR-012).
// Observe the local volume, pick a reachable spot a few voxels ahead, and navigate to it.
// This is the seed the planner can select on turn one and the shape it authors new skills against:
// a plain ESM module exporting { signature, run } written against the adapter API (opaque ids).

export const signature = {
  id: "wander",
  description: "move to a reachable open spot a short distance ahead to explore the surroundings",
  args: [{ name: "maxDistance", description: "how far to travel in voxels (default 8)" }],
  preconditions: "a body exists and there is somewhere to stand nearby",
};

/** Farthest exposed block within range that has two empty voxels above it, biased to straight ahead. */
function pickDestination(snapshot, maxDistance) {
  const { position, orientation } = snapshot.self;
  const facing = { x: -Math.sin(orientation.yaw), z: -Math.cos(orientation.yaw) };
  const occupied = new Set(snapshot.blocks.map((b) => `${b.pos.x},${b.pos.y},${b.pos.z}`));
  let best = null;
  for (const { pos } of snapshot.blocks) {
    if (occupied.has(`${pos.x},${pos.y + 1},${pos.z}`)) continue;
    if (occupied.has(`${pos.x},${pos.y + 2},${pos.z}`)) continue;
    const dx = pos.x + 0.5 - position.x;
    const dz = pos.z + 0.5 - position.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 3 || dist > maxDistance || Math.abs(pos.y + 1 - position.y) > 3) continue;
    const ahead = (dx * facing.x + dz * facing.z) / dist;
    const score = dist + 4 * ahead;
    if (best === null || score > best.score) best = { pos, score };
  }
  return best ? { x: best.pos.x + 0.5, y: best.pos.y + 1, z: best.pos.z + 0.5 } : null;
}

export async function run(world, ctx, args) {
  const maxDistance = typeof args.maxDistance === "number" ? args.maxDistance : 8;
  const snapshot = await world.observe();
  const destination = pickDestination(snapshot, maxDistance);
  if (destination === null) {
    return { status: "failed", detail: "nowhere to stand within range" };
  }
  if (ctx.signal.aborted) return { status: "failed", detail: "aborted before moving" };
  const result = await world.act({ kind: "navigate", target: { kind: "point", pos: destination } });
  if (result.status === "done") {
    return { status: "done", detail: `navigated, ${result.effects.length} effects` };
  }
  return {
    status: "failed",
    detail: `navigate ${result.status}${result.reason ? ` (${result.reason})` : ""}`,
  };
}
