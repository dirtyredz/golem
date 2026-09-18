/**
 * Semantic lessons — the distilled claims the agent has formed about the opaque world, the third
 * memory layer beside the hazard tags (`tags.ts`) and the episodic log (`outcome-log.ts`).
 *
 * A lesson is opaque text the agent produced from its own experience ("entity_7 rushes then bursts
 * when within 3") — never a name, never game knowledge injected from outside. Lessons carry a
 * confidence and may supersede an earlier lesson as evidence sharpens. They live outside the prompt
 * and are pulled in bounded top-K by `retrieval.ts`; the whole set is never handed to the model.
 *
 * Reflection (P4) is what mints most lessons by compacting a window of episodes; in P2 the planner
 * may record one directly. This store only holds and persists them.
 */

import type { Unsubscribe } from "../adapter/index.js";

export interface LessonRecord {
  readonly id: string;
  /** The distilled claim. Opaque text only. */
  readonly text: string;
  readonly confidence: number;
  /** The closed `seq` range of outcome-log episodes it was distilled from, when known. */
  readonly sourceWindow?: { readonly fromSeq: number; readonly toSeq: number };
  /** The lesson id this one replaces, if any. */
  readonly supersedes?: string;
  readonly tick: number;
}

export type LessonChangeListener = (record: LessonRecord) => void;

/** The read face retrieval and the planner get. */
export interface LessonReader {
  all(): readonly LessonRecord[];
  get(id: string): LessonRecord | undefined;
}

export class LessonStore implements LessonReader {
  private readonly records = new Map<string, LessonRecord>();
  private readonly superseded = new Set<string>();
  private readonly listeners = new Set<LessonChangeListener>();
  private counter = 0;

  /** Add a lesson. If `id` is omitted a fresh one is minted. Listeners run synchronously. */
  add(lesson: Omit<LessonRecord, "id"> & { id?: string }): LessonRecord {
    const id = lesson.id ?? `lesson_${this.counter++}`;
    const record: LessonRecord = { ...lesson, id };
    this.records.set(id, record);
    if (record.supersedes !== undefined) this.superseded.add(record.supersedes);
    for (const listener of this.listeners) listener(record);
    return record;
  }

  get(id: string): LessonRecord | undefined {
    return this.records.get(id);
  }

  /** Every live (non-superseded) lesson, newest first. */
  all(): readonly LessonRecord[] {
    return [...this.records.values()]
      .filter((r) => !this.superseded.has(r.id))
      .sort((a, b) => b.tick - a.tick);
  }

  onChange(listener: LessonChangeListener): Unsubscribe {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** All records including superseded ones, for persistence. */
  toRecords(): readonly LessonRecord[] {
    return [...this.records.values()];
  }

  /** Rebuild from persisted records (no listeners fire). */
  load(records: readonly LessonRecord[]): void {
    let maxCounter = 0;
    for (const record of records) {
      this.records.set(record.id, record);
      if (record.supersedes !== undefined) this.superseded.add(record.supersedes);
      const match = /^lesson_(\d+)$/.exec(record.id);
      if (match) maxCounter = Math.max(maxCounter, Number(match[1]) + 1);
    }
    this.counter = Math.max(this.counter, maxCounter);
  }
}
