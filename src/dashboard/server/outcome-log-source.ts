/**
 * The REAL `LogSource`: reads and tails George's on-disk episodic outcome log,
 * `<dataDir>/<worldId>/outcome-log.jsonl` (`src/memory/outcome-log.ts`, ADR-024). One JSON record
 * per line, append-only, so tailing is: re-read the file on change and emit every record whose
 * `seq` is newer than the last one seen (seq is monotonic, so this is robust to partial trailing
 * lines mid-append — an incomplete line simply fails to parse and is picked up on the next change).
 *
 * Pure reader: it opens the file read-only and never writes. A missing file (no George run yet)
 * yields an empty snapshot and, once the world directory exists, tails it for the first record.
 */

import { existsSync, readFileSync, watch, type FSWatcher } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname } from "node:path";

import type { LogRecord } from "../model/envelope.js";
import type { LogSource, Unsubscribe } from "./sources.js";

/** Same envelope guard as `src/memory/outcome-log.ts`; a parsed line must carry the envelope. */
function isLogRecord(value: unknown): value is LogRecord {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v["seq"] === "number" &&
    typeof v["tick"] === "number" &&
    typeof v["wallClock"] === "string" &&
    typeof v["kind"] === "string" &&
    "payload" in v
  );
}

function parseLog(text: string): LogRecord[] {
  const out: LogRecord[] = [];
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (trimmed === "") continue;
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (isLogRecord(parsed)) out.push(parsed);
    } catch {
      // A partial trailing line written mid-flush; it becomes valid on the next change.
    }
  }
  return out;
}

export interface OutcomeLogSource extends LogSource {
  close(): void;
}

/**
 * @param filePath absolute path to the world's `outcome-log.jsonl`.
 * @param log      diagnostics sink (never throws into the caller).
 */
export function createOutcomeLogSource(
  filePath: string,
  log: (line: string) => void = () => {},
): OutcomeLogSource {
  const records: LogRecord[] = [];
  const listeners = new Set<(record: LogRecord) => void>();
  let lastSeq = -1;
  let watcher: FSWatcher | undefined;
  let rereadTimer: NodeJS.Timeout | undefined;

  async function reread(): Promise<void> {
    let text: string;
    try {
      text = await readFile(filePath, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        log(`outcome-log read failed: ${(error as Error).message}`);
      }
      return;
    }
    for (const record of parseLog(text)) {
      if (record.seq <= lastSeq) continue;
      lastSeq = record.seq;
      records.push(record);
      for (const listener of listeners) listener(record);
    }
  }

  // Prime synchronously so `snapshot()` is populated before the server starts listening. No
  // listeners exist yet, so this only fills `records` / `lastSeq`; it never notifies.
  try {
    for (const record of parseLog(readFileSync(filePath, "utf8"))) {
      if (record.seq <= lastSeq) continue;
      lastSeq = record.seq;
      records.push(record);
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      log(`outcome-log initial read failed: ${(error as Error).message}`);
    }
  }

  const dir = dirname(filePath);
  if (existsSync(dir)) {
    try {
      watcher = watch(dir, (_event, filename) => {
        // On Windows `filename` is the changed entry; null on some platforms — re-read either way.
        if (filename !== null && !filePath.endsWith(String(filename))) return;
        if (rereadTimer) return;
        rereadTimer = setTimeout(() => {
          rereadTimer = undefined;
          void reread();
        }, 60);
      });
    } catch (error) {
      log(`outcome-log watch failed (${dir}): ${(error as Error).message}`);
    }
  } else {
    log(`outcome-log world directory not present yet: ${dir}`);
  }

  return {
    snapshot: () => records.slice(),
    subscribe(listener: (record: LogRecord) => void): Unsubscribe {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    close() {
      if (rereadTimer) clearTimeout(rereadTimer);
      watcher?.close();
      listeners.clear();
    },
  };
}
