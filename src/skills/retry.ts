/**
 * The Voyager author/repair loop's mechanics — the "execution + timeout + repair-trigger" half
 * (docs/ROADMAP.md P2). Authoring the code is the planner's LLM call; this module runs a skill,
 * and on failure packages the error plus a fresh snapshot and asks an injected `repair` callback
 * for new code, rewrites the skill, and retries up to a bound.
 *
 * The `repair` callback is how the planner plugs in without this module importing it (dependency
 * stays skills → adapter, never skills → planner). Each attempt is surfaced through `onRun` so the
 * caller can emit a `skill_run` record — skills does not touch the outcome log itself.
 */

import type { GameAdapter, Snapshot } from "../adapter/index.js";
import { executeSkill, type ExecutionOutcome } from "./executor.js";
import { readSkillSource, writeSkill } from "./loader.js";
import type { SignatureIndex, SkillModule } from "./signature.js";

export interface RepairRequest {
  readonly skillId: string;
  /** The source that just failed, so the planner can rewrite it. */
  readonly previousCode: string | null;
  /** 1-based index of the attempt that failed. */
  readonly attempt: number;
  readonly outcome: ExecutionOutcome;
  /** A live snapshot taken right after the failure — the world is its own memory (ADR-006). */
  readonly snapshot: Snapshot | null;
}

/** Returns new skill code, or null to give up repairing. */
export type Repair = (request: RepairRequest) => Promise<string | null>;

export interface RunWithRepairOptions {
  readonly dir: string;
  readonly index: SignatureIndex;
  readonly world: GameAdapter;
  readonly module: SkillModule;
  readonly args: Record<string, unknown>;
  readonly timeoutMs: number;
  readonly maxRetries: number;
  readonly repair: Repair;
  readonly log: (line: string) => void;
  /** Called after every attempt with its outcome and 0-based retry number. */
  readonly onRun?: (outcome: ExecutionOutcome, retries: number) => void;
  readonly now?: () => number;
  readonly signal?: AbortSignal;
}

export interface RunWithRepairResult {
  readonly outcome: ExecutionOutcome;
  /** How many repairs were performed before this outcome (0 = succeeded first try). */
  readonly retries: number;
  /** The module that produced the final outcome (may be a repaired rewrite). */
  readonly module: SkillModule;
}

async function freshSnapshot(world: GameAdapter): Promise<Snapshot | null> {
  try {
    return await world.observe();
  } catch {
    return null;
  }
}

export async function runWithRepair(options: RunWithRepairOptions): Promise<RunWithRepairResult> {
  const { world, index, dir, skillId } = { ...options, skillId: options.module.signature.id };
  let module = options.module;
  let retries = 0;

  for (;;) {
    const outcome = await executeSkill(module, {
      world,
      args: options.args,
      timeoutMs: options.timeoutMs,
      log: options.log,
      ...(options.now ? { now: options.now } : {}),
      ...(options.signal ? { signal: options.signal } : {}),
    });
    options.onRun?.(outcome, retries);

    if (outcome.outcome !== "failed" || retries >= options.maxRetries) {
      return { outcome, retries, module };
    }

    const previousCode = await readSkillSource(dir, skillId);
    const snapshot = await freshSnapshot(world);
    options.log(
      `${skillId} failed (${outcome.reason ?? "?"}); requesting repair ${retries + 1}/${options.maxRetries}`,
    );
    const newCode = await options.repair({
      skillId,
      previousCode,
      attempt: retries + 1,
      outcome,
      snapshot,
    });
    if (newCode === null) {
      return { outcome, retries, module };
    }
    try {
      module = await writeSkill(dir, skillId, newCode, index);
    } catch (error) {
      options.log(`${skillId} repair rewrite failed: ${(error as Error).message}`);
      return { outcome, retries, module };
    }
    retries += 1;
  }
}
