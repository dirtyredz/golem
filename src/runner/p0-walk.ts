/**
 * P0 stand-in behaviour: until a planner exists (P2), this is what George does after spawning —
 * observe, pick a spot a few voxels ahead, `navigate` to it, and log what came back. On every
 * respawn it does it again. That is exactly the ROADMAP P0 acceptance ("connects, walks somewhere,
 * respawns, the viewer shows it").
 *
 * Written against the agent-facing barrel only: opaque ids in, opaque ids out. When the planner
 * lands this file is deleted, not extended.
 */

import type { ActionResult, AdapterEvent, GameAdapter, Snapshot } from "../adapter/index.js";

const WALK_DISTANCE = 8;
/** Log at most this many events of each kind per minute, so a busy world does not flood stdout. */
const EVENT_LOG_CAP_PER_MINUTE = 20;

const MIN_WALK_DISTANCE = 3;

/**
 * Pick a spot to walk to FROM the snapshot: the farthest exposed block with two empty voxels above
 * it (somewhere to stand), preferably ahead of us, within `WALK_DISTANCE`. The snapshot lists
 * exposed blocks only, so "nothing listed above it" is the best available test for headroom.
 * Returns null when the snapshot shows nowhere to stand.
 */
function pickDestination(snapshot: Snapshot): { x: number; y: number; z: number } | null {
  const { position, orientation } = snapshot.self;
  // The body's yaw convention: the facing direction is (-sin yaw, 0, -cos yaw) — yaw 0 faces -z.
  const facing = { x: -Math.sin(orientation.yaw), z: -Math.cos(orientation.yaw) };
  const occupied = new Set(snapshot.blocks.map((b) => `${b.pos.x},${b.pos.y},${b.pos.z}`));
  let best: { pos: { x: number; y: number; z: number }; score: number } | null = null;
  for (const { pos } of snapshot.blocks) {
    if (occupied.has(`${pos.x},${pos.y + 1},${pos.z}`)) continue;
    if (occupied.has(`${pos.x},${pos.y + 2},${pos.z}`)) continue;
    const dx = pos.x + 0.5 - position.x;
    const dz = pos.z + 0.5 - position.z;
    const dist = Math.hypot(dx, dz);
    if (dist < MIN_WALK_DISTANCE || dist > WALK_DISTANCE || Math.abs(pos.y + 1 - position.y) > 3) {
      continue;
    }
    const ahead = (dx * facing.x + dz * facing.z) / dist; // cosine to the facing direction
    const score = dist + 4 * ahead;
    if (best === null || score > best.score) best = { pos, score };
  }
  return best ? { x: best.pos.x + 0.5, y: best.pos.y + 1, z: best.pos.z + 0.5 } : null;
}

function describe(result: ActionResult): string {
  const moved = result.effects.find((e) => e.kind === "moved");
  const where = moved
    ? ` to (${moved.to.x.toFixed(1)}, ${moved.to.y.toFixed(1)}, ${moved.to.z.toFixed(1)})`
    : "";
  return `${result.kind} ${result.status}${result.reason ? ` (${result.reason})` : ""}${where}, ${result.effects.length} effects, ticks ${result.startedTick}→${result.endedTick}`;
}

export function runP0Walk(agent: GameAdapter, log: (line: string) => void): () => void {
  let walking = false;
  const counts = new Map<AdapterEvent["kind"], number>();
  const resetCounts = setInterval(() => counts.clear(), 60_000);
  resetCounts.unref();

  const walk = async (): Promise<void> => {
    if (walking) return;
    walking = true;
    try {
      const snapshot = await agent.observe();
      log(
        `observed tick ${snapshot.tick}: ${snapshot.entities.length} entities, ${snapshot.blocks.length} blocks${snapshot.bounds.blocksTruncated ? " (truncated)" : ""}, ${snapshot.self.stats.map((s) => `${s.id}=${s.value}`).join(" ")}`,
      );
      const destination = pickDestination(snapshot);
      if (destination === null) {
        log("nowhere to stand in the snapshot; not walking");
        return;
      }
      const result = await agent.act({
        kind: "navigate",
        target: { kind: "point", pos: destination },
      });
      log(describe(result));
    } catch (error) {
      log(`walk aborted: ${(error as Error).message}`);
    } finally {
      walking = false;
    }
  };

  const unsubscribe = agent.subscribe((event) => {
    const n = (counts.get(event.kind) ?? 0) + 1;
    counts.set(event.kind, n);
    if (n <= EVENT_LOG_CAP_PER_MINUTE && event.kind !== "action_result") {
      log(`event ${JSON.stringify(event)}`);
    }
    if (event.kind === "respawned" || (event.kind === "session" && event.state === "connected")) {
      void walk();
    }
  });

  if (agent.isAlive()) void walk();
  return () => {
    unsubscribe();
    clearInterval(resetCounts);
  };
}
