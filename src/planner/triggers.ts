/**
 * When the planner is allowed to spend a token. NEVER per tick (docs/GOTCHAS.md "Cost bombs"): the
 * planner fires only on meaningful events — a goal reached or failed, a novel situation (an id not
 * seen before), or a periodic reflection tick measured in minutes. This module decides novelty and
 * hardness; the loop owns the timers and the event wiring.
 *
 * A HARD trigger routes to the more capable model (ADR-008/ADR-023): repeated failure, or a novel
 * situation reached while already stuck.
 */

import type { Snapshot } from "../adapter/index.js";

/** Reflection cadence — minutes, not ticks. */
export const PERIODIC_REFLECTION_MS = 120_000;

/** Consecutive failed decisions at or above which the next call escalates to the hard model. */
export const HARD_FAILURE_THRESHOLD = 3;

/** Tracks which opaque ids have been seen, so a genuinely new one can trigger a decision. */
export class NoveltyTracker {
  private readonly seen = new Set<string>();

  /** Record every id in a snapshot; return the ones that were new (and are now marked seen). */
  firstSeen(snapshot: Snapshot): readonly string[] {
    const fresh: string[] = [];
    const consider = (id: string): void => {
      if (!this.seen.has(id)) {
        this.seen.add(id);
        fresh.push(id);
      }
    };
    for (const e of snapshot.entities) consider(e.type);
    for (const b of snapshot.blocks) consider(b.type);
    for (const s of snapshot.inventory.slots) consider(s.stack.item);
    return fresh;
  }

  has(id: string): boolean {
    return this.seen.has(id);
  }

  get count(): number {
    return this.seen.size;
  }
}

/** Is this call a hard moment given the trigger and the current failure streak? */
export function isHardMoment(consecutiveFailures: number): boolean {
  return consecutiveFailures >= HARD_FAILURE_THRESHOLD;
}
