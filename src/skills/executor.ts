/**
 * The sandboxed executor: run one skill under a HARD timeout and a catch-all boundary, and report
 * an outcome the log can record. "Sandbox" here is capability-limiting plus the timeout, not VM
 * isolation — a skill must call the live, in-process adapter, so it cannot be moved behind an IPC
 * boundary (docs/GOTCHAS.md; true worker/VM isolation is deferred, docs/BACKLOG.md). Three things
 * bound a skill:
 *
 *  1. It only receives what it is handed — the adapter and a small `ctx` (log, abort signal,
 *     abortable sleep). No fs, no require, no wall clock beyond `sleep`.
 *  2. A hard timeout aborts the run; a cooperative skill sees `ctx.signal` and bails. A skill that
 *     ignores the signal is abandoned (its outcome reported as `timeout`); it cannot outlive the
 *     process's next preempt because the body serialises one action at a time.
 *  3. The adapter it is handed is the GUARDED one (`reflex/invariants/guard.ts`), so even a buggy
 *     or hostile skill cannot break the block underfoot or path into a lethal voxel.
 */

import type { GameAdapter } from "../adapter/index.js";
import type { SkillContext, SkillModule } from "./signature.js";

export interface ExecutionOutcome {
  readonly outcome: "done" | "failed" | "cancelled";
  /** Why it did not complete: `timeout`, `threw`, or the skill's own note. */
  readonly reason?: string;
  readonly detail?: string;
  readonly durationMs: number;
}

export interface ExecuteOptions {
  readonly world: GameAdapter;
  readonly args: Record<string, unknown>;
  readonly timeoutMs: number;
  readonly log?: (line: string) => void;
  /** Injectable for tests; defaults to `Date.now`. */
  readonly now?: () => number;
  /** An external cancel, e.g. death mid-skill. Composed with the timeout. */
  readonly signal?: AbortSignal;
}

class AbortError extends Error {
  constructor() {
    super("aborted");
    this.name = "AbortError";
  }
}

const TIMEOUT = Symbol("timeout");

function abortableSleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new AbortError());
      return;
    }
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        reject(new AbortError());
      },
      { once: true },
    );
  });
}

export async function executeSkill(
  module: SkillModule,
  options: ExecuteOptions,
): Promise<ExecutionOutcome> {
  const now = options.now ?? Date.now;
  const log = options.log ?? (() => undefined);
  const started = now();

  const controller = new AbortController();
  const onExternalAbort = (): void => controller.abort();
  if (options.signal) {
    if (options.signal.aborted) controller.abort();
    else options.signal.addEventListener("abort", onExternalAbort, { once: true });
  }
  const timer = setTimeout(() => controller.abort(), options.timeoutMs);

  const ctx: SkillContext = {
    log,
    signal: controller.signal,
    sleep: (ms: number) => abortableSleep(ms, controller.signal),
  };

  const timeoutRace = new Promise<never>((_, reject) => {
    controller.signal.addEventListener("abort", () => reject(TIMEOUT), { once: true });
  });

  const elapsed = (): number => now() - started;

  try {
    const result = await Promise.race([
      Promise.resolve().then(() => module.run(options.world, ctx, options.args)),
      timeoutRace,
    ]);
    if (result && result.status === "failed") {
      return {
        outcome: "failed",
        reason: result.detail ?? "reported failed",
        durationMs: elapsed(),
      };
    }
    return {
      outcome: "done",
      ...(result?.detail !== undefined ? { detail: result.detail } : {}),
      durationMs: elapsed(),
    };
  } catch (error) {
    if (error === TIMEOUT || (error instanceof AbortError && options.signal?.aborted)) {
      const externallyCancelled = options.signal?.aborted === true;
      return {
        outcome: externallyCancelled ? "cancelled" : "failed",
        reason: externallyCancelled ? "cancelled" : "timeout",
        durationMs: elapsed(),
      };
    }
    return {
      outcome: "failed",
      reason: "threw",
      detail: (error as Error).message,
      durationMs: elapsed(),
    };
  } finally {
    clearTimeout(timer);
    controller.abort();
    if (options.signal) options.signal.removeEventListener("abort", onExternalAbort);
  }
}
