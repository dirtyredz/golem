/**
 * Avoid radius — keep distance from anything whose TYPE the agent has learned to fear (an entity
 * type tagged `threat` in memory, earned by being hit by one). Runs on the periodic scan: if any
 * tagged threat is inside `avoidRadius`, step away from their centroid. Untagged entities are
 * ignored, however they look — the agent has no prior about what is dangerous.
 */

import type { Snapshot, Vec3 } from "../../adapter/index.js";
import { fleePoint } from "../flee-point.js";
import { PRIORITY, type ReflexIntent, type ReflexRule, type RuleContext } from "../rule.js";

export function threatsWithin(snapshot: Snapshot, ctx: RuleContext, radius: number): Vec3[] {
  const r2 = radius * radius;
  const out: Vec3[] = [];
  for (const e of snapshot.entities) {
    if (!ctx.tags.has(e.type, "threat")) continue;
    const { x, y, z } = e.relative;
    if (x * x + y * y + z * z <= r2) out.push(e.position);
  }
  return out;
}

export class AvoidRadius implements ReflexRule {
  readonly name = "avoid-radius";

  onScan(snapshot: Snapshot, ctx: RuleContext): ReflexIntent | null {
    const threats = threatsWithin(snapshot, ctx, ctx.params.avoidRadius);
    if (threats.length === 0) return null;
    const self = snapshot.self;
    const pos = fleePoint(self.position, threats, ctx.params.avoidRadius, self.orientation);
    return {
      rule: this.name,
      priority: PRIORITY.avoid,
      holdMs: ctx.params.avoidHoldMs,
      timeoutMs: ctx.params.avoidHoldMs * 2,
      request: { kind: "navigate", target: { kind: "point", pos }, tolerance: 1 },
    };
  }
}
