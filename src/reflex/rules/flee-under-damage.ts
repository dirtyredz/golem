/**
 * Flee under damage — the day-one survival reflex (ADR-017). It watches the `damaged` EVENT, not
 * a health bar: the agent does not know which stat is life, but a hit is perceivable like pain.
 * A single heavy hit, or enough damage inside the sliding window, and it runs — away from the
 * attributed source when there is one, backwards otherwise.
 */

import type { AdapterEvent, Vec3 } from "../../adapter/index.js";
import { damageInWindow, fleePoint, type DamageWindowEntry } from "../flee-point.js";
import { PRIORITY, type ReflexIntent, type ReflexRule, type RuleContext } from "../rule.js";

export class FleeUnderDamage implements ReflexRule {
  readonly name = "flee-under-damage";
  private readonly window: DamageWindowEntry[] = [];

  /** Total damage inside the current window (shared with engage/retreat via the layer). */
  recentDamage(now: number, windowMs: number): number {
    return damageInWindow(this.window, now, windowMs);
  }

  onEvent(event: AdapterEvent, ctx: RuleContext): ReflexIntent | null {
    if (event.kind === "respawned") {
      this.window.length = 0;
      return null;
    }
    if (event.kind !== "damaged") return null;
    const amount = Math.abs(event.delta);
    this.window.push({ at: ctx.now, amount });
    const total = damageInWindow(this.window, ctx.now, ctx.params.damageWindowMs);
    if (amount < ctx.params.fleeSingleHitThreshold && total < ctx.params.fleeDamageThreshold) {
      return null;
    }
    const self = ctx.lastScan?.self;
    if (!self) return null; // Nowhere to run from until the first scan says where we are.
    const threats: Vec3[] = [];
    const { source } = event;
    if (source.kind === "block") threats.push(source.pos);
    if (source.kind === "entity") {
      const seen = ctx.lastScan?.entities.find((e) => e.handle === source.handle);
      if (seen) threats.push(seen.position);
    }
    const target = fleePoint(self.position, threats, ctx.params.fleeDistance, self.orientation);
    this.window.length = 0; // One flee per burst.
    return {
      rule: this.name,
      priority: PRIORITY.flee,
      holdMs: ctx.params.fleeHoldMs,
      timeoutMs: ctx.params.fleeHoldMs,
      request: { kind: "navigate", target: { kind: "point", pos: target }, tolerance: 2 },
    };
  }
}
