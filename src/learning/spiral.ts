/**
 * The death-spiral guard (ARCHITECTURE §3, docs/GOTCHAS.md "Watch for death spirals"). A candidate
 * worse than last-good keeps dying until the epoch ends; this is the valve that cuts that short. It
 * counts CONSECUTIVE net-negative respawns and fires once at K, so an unattended run cannot burn the
 * night and the token budget on a losing candidate.
 *
 * Pure counter — the ratchet feeds it each life's survival and, on a fire, performs the force-revert
 * and raises `rethink`. It fires exactly once per spiral: after firing it stays latched until a
 * positive life resets it, so K deaths raise one rethink, not K.
 */

import { DEATH_SPIRAL_K, NET_NEGATIVE_SURVIVAL_TICKS } from "./constants.js";

export interface SpiralGuardOptions {
  /** Consecutive net-negative respawns that trip the guard. */
  readonly k?: number;
  /** A life shorter than this is net-negative regardless of any baseline. */
  readonly netNegativeSurvivalTicks?: number;
}

export class SpiralGuard {
  private readonly k: number;
  private readonly floor: number;
  private streak = 0;
  private latched = false;

  constructor(options: SpiralGuardOptions = {}) {
    this.k = options.k ?? DEATH_SPIRAL_K;
    this.floor = options.netNegativeSurvivalTicks ?? NET_NEGATIVE_SURVIVAL_TICKS;
  }

  /** Consecutive net-negative respawns so far. */
  get consecutive(): number {
    return this.streak;
  }

  /**
   * Record the life that just ended. `baselineMeanSurvivalTicks` (last-good's mean, if any) raises the
   * bar: a life below EITHER the fixed floor or the baseline is net-negative. Returns true exactly on
   * the transition that reaches K — the caller then force-reverts and raises one `rethink`.
   */
  recordLife(survivalTicks: number, baselineMeanSurvivalTicks = 0): boolean {
    const bar = Math.max(this.floor, baselineMeanSurvivalTicks);
    if (survivalTicks >= bar) {
      this.streak = 0;
      this.latched = false;
      return false;
    }
    this.streak += 1;
    if (this.latched) return false;
    if (this.streak >= this.k) {
      this.latched = true;
      return true;
    }
    return false;
  }

  /** Reset after a force-revert so the next spiral must build up K net-negative lives afresh. */
  reset(): void {
    this.streak = 0;
    this.latched = false;
  }
}
