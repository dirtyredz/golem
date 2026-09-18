/**
 * The cancellation vocabulary shared by the dispatcher and the per-action modules: a
 * `CancelSignal` the action polls, and the two error classes that carry an outcome up to the
 * dispatcher (`Cancelled` → cancelled / timeout, `Failed` → failed with a contract reason).
 */

import type { FailureReason } from "../../adapter/actions.js";

export class Cancelled extends Error {
  constructor(readonly outcome: "cancelled" | "timeout") {
    super(outcome);
  }
}

export class Failed extends Error {
  constructor(readonly reason: FailureReason) {
    super(reason);
  }
}

export interface CancelSignal {
  /** Non-null once the action has been cancelled or timed out. */
  cancelled(): Cancelled | null;
}

/** Sleep that wakes early on cancellation. */
export function sleep(ms: number, signal: CancelSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setInterval(() => {
      const c = signal.cancelled();
      if (c) {
        clearInterval(timer);
        reject(c);
      }
    }, 50);
    setTimeout(() => {
      clearInterval(timer);
      const c = signal.cancelled();
      if (c) reject(c);
      else resolve();
    }, ms);
  });
}
