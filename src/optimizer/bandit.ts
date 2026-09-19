/**
 * A UCB1 multi-armed bandit over discrete candidate param sets (ROADMAP P4). Each arm is a named
 * `ReflexParamPatch` preset (`candidates.ts`); the reward is the optimizer's fitness of the epoch that
 * trialed it (`fitness.ts`). UCB1 balances exploiting the best arm so far against exploring the
 * under-sampled ones, so the search does not lock onto a lucky early candidate.
 *
 * Pure state machine — no clock, no I/O, no game. The optimizer owns when to `select` and `update`;
 * `ratchet-store`-style persistence serialises `toState()`. Rewards are assumed non-negative (the
 * fitness score is), which keeps the confidence term well-behaved.
 */

export interface BanditArmState {
  readonly id: string;
  readonly count: number;
  readonly totalReward: number;
}

export interface BanditState {
  readonly arms: readonly BanditArmState[];
  readonly totalPulls: number;
}

/** Exploration constant of UCB1; √2 is the textbook default. */
export const DEFAULT_UCB_C = Math.SQRT2;

export class Bandit {
  private readonly arms = new Map<string, { count: number; totalReward: number }>();
  private totalPulls = 0;

  constructor(
    armIds: readonly string[],
    private readonly c: number = DEFAULT_UCB_C,
    state?: BanditState,
  ) {
    for (const id of armIds) this.arms.set(id, { count: 0, totalReward: 0 });
    if (state) {
      this.totalPulls = state.totalPulls;
      for (const arm of state.arms) {
        // Only restore arms still in the catalogue; a preset removed since is dropped.
        if (this.arms.has(arm.id)) {
          this.arms.set(arm.id, { count: arm.count, totalReward: arm.totalReward });
        }
      }
    }
  }

  /** Mean observed reward of an arm, or 0 if never pulled. */
  meanReward(id: string): number {
    const arm = this.arms.get(id);
    return arm && arm.count > 0 ? arm.totalReward / arm.count : 0;
  }

  /** How many times an arm has been pulled. */
  pulls(id: string): number {
    return this.arms.get(id)?.count ?? 0;
  }

  /**
   * Pick the next arm. Any never-pulled arm is chosen first (UCB1 requires one sample of each); once
   * all have a sample, the arm maximising `mean + c·√(ln(totalPulls) / count)` wins. Deterministic
   * given the state (ties break toward the earliest-declared arm).
   */
  select(): string {
    let best: { id: string; value: number } | null = null;
    for (const [id, arm] of this.arms) {
      if (arm.count === 0) return id;
      const mean = arm.totalReward / arm.count;
      const bonus = this.c * Math.sqrt(Math.log(this.totalPulls) / arm.count);
      const value = mean + bonus;
      if (best === null || value > best.value) best = { id, value };
    }
    if (best === null) throw new Error("bandit has no arms to select");
    return best.id;
  }

  /** Record the reward observed for the arm that was last trialed. */
  update(id: string, reward: number): void {
    const arm = this.arms.get(id);
    if (!arm) return;
    arm.count += 1;
    arm.totalReward += reward;
    this.totalPulls += 1;
  }

  /** The arm with the highest mean reward so far (the best-known candidate). */
  best(): string | null {
    let best: { id: string; mean: number } | null = null;
    for (const [id, arm] of this.arms) {
      if (arm.count === 0) continue;
      const mean = arm.totalReward / arm.count;
      if (best === null || mean > best.mean) best = { id, mean };
    }
    return best?.id ?? null;
  }

  /** True once every arm has been sampled at least `minPulls` times. */
  allSampled(minPulls = 1): boolean {
    for (const arm of this.arms.values()) if (arm.count < minPulls) return false;
    return true;
  }

  toState(): BanditState {
    return {
      totalPulls: this.totalPulls,
      arms: [...this.arms.entries()].map(([id, arm]) => ({
        id,
        count: arm.count,
        totalReward: arm.totalReward,
      })),
    };
  }
}
