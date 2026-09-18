/**
 * Flee on a low vital — the LEARNED refinement of flee-under-damage (ADR-017). Inert until the
 * mortality learner has correlated a `stat_N` with death confidently enough; from then on a
 * `stat_changed` that drops that stat to a low fraction of its bar triggers a flee before the next
 * hit lands. Which stat that is comes from memory, never from a declaration.
 */

import type { AdapterEvent, Vec3 } from "../../adapter/index.js";
import { fleePoint } from "../flee-point.js";
import { PRIORITY, type ReflexIntent, type ReflexRule, type RuleContext } from "../rule.js";

export class FleeLowVital implements ReflexRule {
  readonly name = "flee-low-vital";
  private armed = true;

  onEvent(event: AdapterEvent, ctx: RuleContext): ReflexIntent | null {
    if (event.kind === "respawned") {
      this.armed = true;
      return null;
    }
    if (event.kind !== "stat_changed") return null;
    const anchor = ctx.mortality;
    if (!anchor || anchor.confidence < ctx.params.fleeVitalMinConfidence) return null;
    if (event.stat.id !== anchor.stat) return null;
    const max = event.stat.max;
    if (max === undefined || max <= 0) return null;
    const fraction = event.stat.value / max;
    if (fraction > ctx.params.fleeVitalFraction) {
      this.armed = true; // Recovered; may fire again on the next dip.
      return null;
    }
    if (!this.armed) return null;
    const self = ctx.lastScan?.self;
    if (!self) return null;
    const threats: Vec3[] = (ctx.lastScan?.entities ?? [])
      .filter((e) => ctx.tags.has(e.type, "threat"))
      .map((e) => e.position);
    this.armed = false;
    return {
      rule: this.name,
      priority: PRIORITY.flee,
      holdMs: ctx.params.fleeHoldMs,
      timeoutMs: ctx.params.fleeHoldMs,
      request: {
        kind: "navigate",
        target: {
          kind: "point",
          pos: fleePoint(self.position, threats, ctx.params.fleeDistance, self.orientation),
        },
        tolerance: 2,
      },
    };
  }
}
