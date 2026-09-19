/**
 * On-disk persistence for the ratchet (ROADMAP P3: "persisted to disk and git"). The ratchet lives
 * OUTSIDE the avatar and must survive death AND process restart, so its last-good/candidate versions
 * and epoch counters are flushed to `<dataDir>/<worldId>/ratchet.json` and loaded on start — a crash
 * or a stop mid-epoch resumes where it left off rather than losing the candidate window (GOTCHAS:
 * "Persist ratchet state before every mutation, not after").
 *
 * File I/O only; the ratchet's logic and the shape it stores live in `ratchet.ts`. Same per-world,
 * hash-not-name discipline as `memory/store.ts`.
 */

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import type { EpochFitness } from "./fitness.js";
import type { VersionRecord } from "./versions.js";
import type { ReflexParams } from "../reflex/params.js";

/** The serialisable ratchet state (one small JSON file per world). */
export interface RatchetState {
  readonly version: 1;
  /** Last-good / candidate reflex param sets. */
  readonly params: VersionRecord<ReflexParams>;
  /** Last-good's measured deaths-based fitness, or null before any epoch has established a baseline. */
  readonly paramBaseline: EpochFitness | null;
  /** Last-good / candidate source per authored skill id. */
  readonly skills: Record<string, VersionRecord<string>>;
  /** Outcome-log seq at which the current candidate epoch began (fitness is measured from here). */
  readonly seqAtCandidate: number;
  /** Deaths recorded so far in the current evaluation epoch. */
  readonly deathsThisEpoch: number;
}

export interface RatchetStoreOptions {
  readonly dataDir: string;
  readonly worldId: string;
}

export interface RatchetStore {
  /** Load persisted state, or null if none exists yet / it is unreadable. */
  load(): Promise<RatchetState | null>;
  /** Overwrite the state file (append-safe via write-to-path; the file is small). */
  save(state: RatchetState): Promise<void>;
}

function isRatchetState(value: unknown): value is RatchetState {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    v["version"] === 1 &&
    typeof v["params"] === "object" &&
    v["params"] !== null &&
    typeof v["skills"] === "object" &&
    v["skills"] !== null &&
    typeof v["seqAtCandidate"] === "number" &&
    typeof v["deathsThisEpoch"] === "number"
  );
}

export function openRatchetStore(options: RatchetStoreOptions): RatchetStore {
  const filePath = join(options.dataDir, options.worldId, "ratchet.json");
  return {
    async load(): Promise<RatchetState | null> {
      let parsed: unknown;
      try {
        parsed = JSON.parse(await readFile(filePath, "utf8"));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
        throw error;
      }
      return isRatchetState(parsed) ? parsed : null;
    },
    async save(state: RatchetState): Promise<void> {
      await mkdir(dirname(filePath), { recursive: true });
      await writeFile(filePath, JSON.stringify(state, null, 1), "utf8");
    },
  };
}
