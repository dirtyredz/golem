/**
 * The invariant guard — a `GameAdapter` decorator that sits directly above the body. Everything
 * above it (reflex rules, the P0 walk, later skills and the planner) receives the GUARDED adapter,
 * so no caller can issue an action the invariants forbid:
 *
 * - `break` at the block underfoot → `failed / blocked` (never sent).
 * - `navigate` to a point whose voxel, or the voxel it would stand on, is tagged `lethal-contact`
 *   → `failed / unreachable` (never sent). The pathfinder's cost table covers the route; this
 *   covers the destination.
 *
 * The guard is frozen and holds no setter: the tag store it reads can only grow. A refused action
 * still produces an `ActionResult` (with a fresh handle) so callers see a normal outcome.
 */

import type {
  ActionOptions,
  ActionRequest,
  ActionResult,
  BlockTypeId,
  FailureReason,
  GameAdapter,
  Vec3,
} from "../../adapter/index.js";
import type { TagReader } from "../../memory/tags.js";
import { isLethalContact } from "./lethal-contact.js";
import { isUnderfoot } from "./underfoot.js";

export type InvariantVerdict =
  { readonly ok: true } | { readonly ok: false; readonly reason: FailureReason };

export interface GuardProbe {
  /** Where the body's feet are right now. */
  selfPosition(): Promise<Vec3>;
  /** The opaque type at a voxel, or null for empty space. */
  blockTypeAt(pos: Vec3): Promise<BlockTypeId | null>;
}

/** The decision, separated from the adapter plumbing so it can be unit-tested with a fake probe. */
export async function checkInvariants(
  request: ActionRequest,
  tags: TagReader,
  probe: GuardProbe,
): Promise<InvariantVerdict> {
  if (request.kind === "break") {
    const self = await probe.selfPosition();
    if (isUnderfoot(self, request.pos)) return { ok: false, reason: "blocked" };
    return { ok: true };
  }
  if (request.kind === "navigate" && request.target.kind === "point") {
    const p = request.target.pos;
    const feet = { x: Math.floor(p.x), y: Math.floor(p.y), z: Math.floor(p.z) };
    const [inside, below] = await Promise.all([
      probe.blockTypeAt(feet),
      probe.blockTypeAt({ ...feet, y: feet.y - 1 }),
    ]);
    if (isLethalContact(tags, inside) || isLethalContact(tags, below)) {
      return { ok: false, reason: "unreachable" };
    }
  }
  return { ok: true };
}

/** Refused actions never reach the body, so they get handles from a separate, negative series. */
let refusedHandles = 0;

export function guardAdapter(inner: GameAdapter, tags: TagReader): GameAdapter {
  const probe: GuardProbe = {
    selfPosition: async () => {
      const snap = await inner.observe({ includeBlocks: false, maxEntities: 0 });
      return snap.self.position;
    },
    blockTypeAt: async (pos) => {
      const seen = await inner.inspect({ kind: "block", pos });
      return seen.kind === "block" ? seen.block.type : null;
    },
  };
  const guarded: GameAdapter = {
    capabilities: inner.capabilities,
    observe: (query) => inner.observe(query),
    inspect: (target) => inner.inspect(target),
    subscribe: (listener) => inner.subscribe(listener),
    setNavigationCosts: (costs) => inner.setNavigationCosts(costs),
    isAlive: () => inner.isAlive(),
    close: () => inner.close(),
    async act(request: ActionRequest, options?: ActionOptions): Promise<ActionResult> {
      const verdict = await checkInvariants(request, tags, probe);
      if (verdict.ok) return inner.act(request, options);
      refusedHandles += 1;
      return {
        handle: `a${-refusedHandles}`,
        kind: request.kind,
        status: "failed",
        reason: verdict.reason,
        effects: [],
        startedTick: 0,
        endedTick: 0,
      };
    },
  };
  return Object.freeze(guarded);
}
