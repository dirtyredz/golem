/**
 * The episodic outcome log — the append-only record of everything the agent does, on disk under
 * `<dataDir>/<worldId>/outcome-log.jsonl`. One JSON record per line; the log is never rewritten,
 * only appended. This file is the FILE I/O; the schema (the CONTRACT read by the ratchet, optimizer,
 * probe, retrieval, and the dashboard) lives in `./outcome-log-types.ts` and is re-exported here so
 * existing importers keep importing from `outcome-log.js`.
 *
 * "Never loaded wholesale into a prompt" (docs/GOTCHAS.md): retrieval returns a bounded top-K, and
 * reflection (P4) will compact old windows into lessons and drop the raw records. Kept in memory
 * for retrieval and the dashboard's live tail; that is not the prompt.
 */

import { appendFile, mkdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import type { OutcomeKind, OutcomeRecord, PayloadOf } from "./outcome-log-types.js";

export type * from "./outcome-log-types.js";

export interface OutcomeLog {
  /** Append one record; assigns `seq` and `wallClock`. Returns the stored record. */
  append<K extends OutcomeKind>(
    kind: K,
    payload: PayloadOf<K>,
    tick: number,
  ): Extract<OutcomeRecord, { kind: K }>;
  /** The most recent `n` records, oldest-first. */
  recent(n: number): readonly OutcomeRecord[];
  /** Every record of one kind, oldest-first. */
  ofKind<K extends OutcomeKind>(kind: K): readonly Extract<OutcomeRecord, { kind: K }>[];
  /** Every record, oldest-first. */
  all(): readonly OutcomeRecord[];
  /** Write everything appended since the last flush; append-only, never rewrites. */
  flush(): Promise<void>;
  /**
   * Drop already-FLUSHED records with `seq < beforeSeq` from the in-memory set, so the raw episodic
   * window does not grow unbounded once reflection has distilled it into lessons (docs/GOTCHAS.md
   * "Reflection compacts and discards"). The on-disk JSONL is untouched (append-only); un-flushed
   * records are never dropped. Callers must prune only BEHIND any active fitness window (the ratchet's
   * `seqAtCandidate`, the optimizer's `seqAtProposal`). Returns how many records were dropped.
   */
  prune(beforeSeq: number): number;
}

export interface OutcomeLogOptions {
  readonly dataDir: string;
  readonly worldId: string;
}

function isEnvelope(value: unknown): value is OutcomeRecord {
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

export async function openOutcomeLog(options: OutcomeLogOptions): Promise<OutcomeLog> {
  const filePath = join(options.dataDir, options.worldId, "outcome-log.jsonl");
  const records: OutcomeRecord[] = [];

  try {
    const text = await readFile(filePath, "utf8");
    for (const line of text.split("\n")) {
      const trimmed = line.trim();
      if (trimmed === "") continue;
      const parsed: unknown = JSON.parse(trimmed);
      if (isEnvelope(parsed)) records.push(parsed);
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }

  let nextSeq = records.length === 0 ? 0 : records[records.length - 1]!.seq + 1;
  let flushedCount = records.length;

  return {
    append<K extends OutcomeKind>(kind: K, payload: PayloadOf<K>, tick: number) {
      const record = {
        seq: nextSeq++,
        tick,
        wallClock: new Date().toISOString(),
        kind,
        payload,
      } as Extract<OutcomeRecord, { kind: K }>;
      records.push(record);
      return record;
    },
    recent(n: number): readonly OutcomeRecord[] {
      return n <= 0 ? [] : records.slice(-n);
    },
    ofKind<K extends OutcomeKind>(kind: K): readonly Extract<OutcomeRecord, { kind: K }>[] {
      return records.filter((r): r is Extract<OutcomeRecord, { kind: K }> => r.kind === kind);
    },
    all(): readonly OutcomeRecord[] {
      return records;
    },
    async flush(): Promise<void> {
      if (flushedCount >= records.length) return;
      const pending = records.slice(flushedCount);
      const lines = pending.map((r) => JSON.stringify(r)).join("\n") + "\n";
      await mkdir(dirname(filePath), { recursive: true });
      await appendFile(filePath, lines, "utf8");
      flushedCount = records.length;
    },
    prune(beforeSeq: number): number {
      let removed = 0;
      // Only drop records already on disk (removed < flushedCount) and below the cutoff.
      while (records.length > 0 && records[0]!.seq < beforeSeq && removed < flushedCount) {
        records.shift();
        removed += 1;
      }
      flushedCount -= removed;
      return removed;
    },
  };
}
