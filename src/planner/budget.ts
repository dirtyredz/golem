/**
 * A rolling per-hour spend cap with a HARD STOP (ROADMAP P4 cost hardening, docs/GOTCHAS.md "Cost
 * bombs"). The planner records each call's dollar cost here; once spend inside the trailing window
 * reaches the configured limit, `overBudget()` is true and the loop halts planner calls — George
 * keeps living on the reflex layer alone — until enough spend ages out of the window and it resumes
 * on its own. This is the valve that stops an unattended run from running away on tokens.
 *
 * Pure and clock-injectable (the window is measured in real time, since cost accrues in real time),
 * so it is unit-testable without waiting an hour. A limit of 0 (or less) DISABLES the cap entirely —
 * `overBudget()` is always false — which is the shipped default: the owner sets a real ceiling only
 * after the prompt-caching fix lands and the first billed run measures real per-call cost.
 */

export const HOUR_MS = 3_600_000;

export interface HourlyBudget {
  /** The configured limit in USD (0 or less = disabled). */
  readonly limitUsd: number;
  /** Record one call's cost against the current window. */
  record(costUsd: number, at?: number): void;
  /** Dollars spent inside the trailing window as of `at`. */
  spentLastHour(at?: number): number;
  /** True when the cap is enabled and the trailing-window spend has reached it. */
  overBudget(at?: number): boolean;
  /** Milliseconds until enough spend ages out of the window to drop back under the limit (0 if under). */
  msUntilUnder(at?: number): number;
}

interface Charge {
  readonly at: number;
  readonly costUsd: number;
}

/**
 * Create a per-hour budget. `windowMs` defaults to one hour; `now` is injectable for tests. Charges
 * older than the window are pruned lazily on every query.
 */
export function createHourlyBudget(
  limitUsd: number,
  windowMs: number = HOUR_MS,
  now: () => number = Date.now,
): HourlyBudget {
  const charges: Charge[] = [];

  function prune(at: number): void {
    const cutoff = at - windowMs;
    while (charges.length > 0 && charges[0]!.at <= cutoff) charges.shift();
  }

  function spent(at: number): number {
    prune(at);
    return charges.reduce((sum, c) => sum + c.costUsd, 0);
  }

  return {
    limitUsd,
    record(costUsd: number, at: number = now()): void {
      if (limitUsd <= 0) return; // disabled — do not even accumulate.
      if (costUsd > 0) charges.push({ at, costUsd });
    },
    spentLastHour(at: number = now()): number {
      return spent(at);
    },
    overBudget(at: number = now()): boolean {
      return limitUsd > 0 && spent(at) >= limitUsd;
    },
    msUntilUnder(at: number = now()): number {
      if (limitUsd <= 0) return 0;
      const total = spent(at);
      if (total < limitUsd) return 0;
      // Remove oldest charges until the remainder would be under the limit; the window frees when the
      // last of those removed expires (its timestamp + windowMs).
      let removed = 0;
      const mustRemove = total - limitUsd; // remaining strictly under limit ⇒ remove more than this
      for (const charge of charges) {
        removed += charge.costUsd;
        if (removed > mustRemove) {
          return Math.max(0, charge.at + windowMs - at);
        }
      }
      return Math.max(0, (charges[charges.length - 1]?.at ?? at) + windowMs - at);
    },
  };
}
