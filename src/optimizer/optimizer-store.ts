/**
 * On-disk persistence for the optimizer's search state (ROADMAP P4), so a long unattended run resumes
 * its bandit statistics and hill-climb position across a restart instead of re-exploring from scratch.
 * One small JSON file per world, `<dataDir>/<worldId>/optimizer.json`, same hash-not-name discipline
 * as `memory/store.ts` and `learning/ratchet-store.ts`. File I/O only; the search logic lives in
 * `optimizer.ts`.
 *
 * This holds only the SEARCH state (which arms have been tried, where the climb is). The trialed param
 * candidate itself lives in the ratchet's `ratchet.json` — the optimizer proposes into that slot and
 * never persists live params here.
 */

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import type { BanditState } from "./bandit.js";
import type { HillClimbState } from "./hillclimb.js";

export type OptimizerPhase = "bandit" | "hillclimb";

/** The serialisable optimizer state (one small JSON file per world). */
export interface OptimizerState {
  readonly version: 1;
  /** Which search phase is active: coarse bandit over presets, then continuous hill-climb. */
  readonly phase: OptimizerPhase;
  readonly bandit: BanditState;
  /** Present once the hill-climb phase has begun. */
  readonly hillclimb: HillClimbState | null;
  /** The arm/candidate id currently on trial in the ratchet, or null when nothing is pending. */
  readonly onTrial: string | null;
  /** Outcome-log seq at which the current trial's window began (its fitness is measured from here). */
  readonly seqAtProposal: number;
}

export interface OptimizerStoreOptions {
  readonly dataDir: string;
  readonly worldId: string;
}

export interface OptimizerStore {
  load(): Promise<OptimizerState | null>;
  save(state: OptimizerState): Promise<void>;
}

function isOptimizerState(value: unknown): value is OptimizerState {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    v["version"] === 1 &&
    (v["phase"] === "bandit" || v["phase"] === "hillclimb") &&
    typeof v["bandit"] === "object" &&
    v["bandit"] !== null &&
    typeof v["seqAtProposal"] === "number"
  );
}

export function openOptimizerStore(options: OptimizerStoreOptions): OptimizerStore {
  const filePath = join(options.dataDir, options.worldId, "optimizer.json");
  return {
    async load(): Promise<OptimizerState | null> {
      let parsed: unknown;
      try {
        parsed = JSON.parse(await readFile(filePath, "utf8"));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
        throw error;
      }
      return isOptimizerState(parsed) ? parsed : null;
    },
    async save(state: OptimizerState): Promise<void> {
      await mkdir(dirname(filePath), { recursive: true });
      await writeFile(filePath, JSON.stringify(state, null, 1), "utf8");
    },
  };
}
