/**
 * Engage / retreat — the combat decision, on the periodic scan. A lone tagged threat inside
 * `engageDistance` is attacked (melee; the body picks the weapon) while the damage taken inside
 * the window stays under `retreatDamageBudget`; over budget, or outnumbered, the rule retreats
 * instead. Retreat outranks engage, engage outranks avoid (a threat inside the engage distance
 * is inside the avoid radius too, so the reverse order would never engage). No health bar is
 * consulted (ADR-017) — the budget is damage taken, which is perceivable from day one.
 */

import type { Snapshot } from "../../adapter/index.js";
import { fleePoint } from "../flee-point.js";
import { PRIORITY, type ReflexIntent, type ReflexRule, type RuleContext } from "../rule.js";
import { threatsWithin } from "./avoid-radius.js";

export class EngageRetreat implements ReflexRule {
  readonly name = "engage-retreat";

  constructor(private readonly recentDamage: (now: number, windowMs: number) => number) {}

  onScan(snapshot: Snapshot, ctx: RuleContext): ReflexIntent | null {
    const { params } = ctx;
    const nearby = threatsWithin(
      snapshot,
      ctx,
      Math.max(params.avoidRadius, params.engageDistance),
    );
    if (nearby.length === 0) return null;
    const taken = this.recentDamage(ctx.now, params.damageWindowMs);
    const outnumbered = nearby.length > params.engageMaxThreats;
    if (taken >= params.retreatDamageBudget || outnumbered) {
      const self = snapshot.self;
      return {
        rule: `${this.name}:retreat`,
        priority: PRIORITY.retreat,
        holdMs: params.fleeHoldMs,
        timeoutMs: params.fleeHoldMs,
        request: {
          kind: "navigate",
          target: {
            kind: "point",
            pos: fleePoint(self.position, nearby, params.fleeDistance, self.orientation),
          },
          tolerance: 2,
        },
      };
    }
    const d2 = params.engageDistance * params.engageDistance;
    const target = snapshot.entities.find((e) => {
      if (!ctx.tags.has(e.type, "threat")) return false;
      const { x, y, z } = e.relative;
      return x * x + y * y + z * z <= d2;
    });
    if (!target) return null;
    return {
      rule: `${this.name}:engage`,
      priority: PRIORITY.engage,
      holdMs: params.engageHoldMs,
      timeoutMs: params.engageHoldMs,
      request: { kind: "attack", handle: target.handle },
    };
  }
}
