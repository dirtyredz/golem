/**
 * On-disk persistence for the P1 memory: hazard tags and the mortality record, one JSON file per
 * world under `<dataDir>/<worldId>/memory.json`. Opaque ids only — the world id is a hash the
 * composition root passes in, never a name.
 *
 * Survives death and restart (the ratchet lives outside the avatar, ADR-003). Flushed on the
 * shutdown seam and on a timer, like the label table; a crash loses at most one interval.
 */

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import type { StatDeclaration } from "../adapter/index.js";
import { LessonStore, type LessonRecord } from "./lessons.js";
import { MortalityLearner, type MortalityRecord } from "./mortality.js";
import { TagStore, type TagRecord } from "./tags.js";

/**
 * The distilled-memory snapshot: tags, mortality, and lessons flushed together as one small file.
 * Version 2 added `lessons` (P2); a version-1 file (tags + mortality only) still loads — its
 * lessons are simply empty. The high-volume episodic stream lives separately in `outcome-log.ts`.
 */
interface MemoryFile {
  readonly version: 1 | 2;
  readonly tags: readonly TagRecord[];
  readonly mortality: MortalityRecord;
  readonly lessons?: readonly LessonRecord[];
}

export interface MemoryStore {
  readonly tags: TagStore;
  readonly mortality: MortalityLearner;
  readonly lessons: LessonStore;
  persist(): Promise<void>;
}

export interface MemoryStoreOptions {
  readonly dataDir: string;
  readonly worldId: string;
  /** The declared stats, so mortality can normalise readings against their bounds. */
  readonly stats: readonly StatDeclaration[];
}

function isMemoryFile(value: unknown): value is MemoryFile {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    (v["version"] === 1 || v["version"] === 2) &&
    Array.isArray(v["tags"]) &&
    typeof v["mortality"] === "object"
  );
}

export async function openMemoryStore(options: MemoryStoreOptions): Promise<MemoryStore> {
  const filePath = join(options.dataDir, options.worldId, "memory.json");
  const tags = new TagStore();
  const mortality = new MortalityLearner(options.stats);
  const lessons = new LessonStore();
  let dirty = false;

  let parsed: unknown;
  try {
    parsed = JSON.parse(await readFile(filePath, "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  if (parsed !== undefined) {
    if (!isMemoryFile(parsed)) throw new Error(`memory ${filePath}: unrecognised file shape`);
    tags.load(parsed.tags);
    mortality.load(parsed.mortality);
    if (parsed.lessons) lessons.load(parsed.lessons);
  }
  tags.onChange(() => {
    dirty = true;
  });
  mortality.onChange(() => {
    dirty = true;
  });
  lessons.onChange(() => {
    dirty = true;
  });

  return {
    tags,
    mortality,
    lessons,
    async persist() {
      if (!dirty) return;
      const file: MemoryFile = {
        version: 2,
        tags: tags.all(),
        mortality: mortality.toRecord(),
        lessons: lessons.toRecords(),
      };
      await mkdir(dirname(filePath), { recursive: true });
      await writeFile(filePath, JSON.stringify(file, null, 1), "utf8");
      dirty = false;
    },
  };
}
