/**
 * Wires the REAL `DashboardSources` over George's runtime data: the tailing outcome-log reader and
 * the derived cost-sample lane, both under `<dataDir>/<worldId>/`. This is the on-disk stand-in the
 * first cut was built against (docs/BACKLOG.md "Wire real sources"); it replaces `src/dashboard/
 * sample/`. Pure reader — nothing here writes, and nothing touches the live agent.
 */

import { readdir, stat } from "node:fs/promises";
import { join } from "node:path";

import { createCostSampleSource } from "./cost-sample-source.js";
import { createOutcomeLogSource } from "./outcome-log-source.js";
import type { DashboardSources } from "./sources.js";

const OUTCOME_LOG = "outcome-log.jsonl";
const LABELS = "labels.json";

/** mtime of the world's freshest data file, or 0 if it has none. */
async function worldMtime(dataDir: string, name: string): Promise<number> {
  let best = 0;
  for (const file of [OUTCOME_LOG, LABELS]) {
    try {
      const info = await stat(join(dataDir, name, file));
      best = Math.max(best, info.mtimeMs);
    } catch {
      // Missing file — ignore.
    }
  }
  return best;
}

/**
 * Pick the world to read. A pinned id wins if its directory exists; otherwise the most recently
 * written world under `dataDir`. Returns `undefined` when there is no world data yet.
 */
export async function resolveWorldId(
  dataDir: string,
  preferred: string | undefined,
): Promise<string | undefined> {
  if (preferred !== undefined) {
    if ((await worldMtime(dataDir, preferred)) > 0) return preferred;
    return preferred; // Honor the pin even if empty; the reader degrades gracefully.
  }
  let entries: string[];
  try {
    const dirents = await readdir(dataDir, { withFileTypes: true });
    entries = dirents.filter((d) => d.isDirectory()).map((d) => d.name);
  } catch {
    return undefined;
  }
  let bestName: string | undefined;
  let bestMtime = 0;
  for (const name of entries) {
    const mtime = await worldMtime(dataDir, name);
    if (mtime > bestMtime) {
      bestMtime = mtime;
      bestName = name;
    }
  }
  return bestName;
}

export interface RealSourcesOptions {
  readonly dataDir: string;
  readonly worldId: string;
  readonly log?: (line: string) => void;
}

export function createRealSources(options: RealSourcesOptions): DashboardSources {
  const log = options.log ?? (() => {});
  const filePath = join(options.dataDir, options.worldId, OUTCOME_LOG);
  const logSource = createOutcomeLogSource(filePath, log);
  const stats = createCostSampleSource(logSource);

  return {
    log: logSource,
    stats,
    close() {
      stats.close();
      logSource.close();
    },
  };
}
