/**
 * Reflection compaction (ROADMAP P4, docs/GOTCHAS.md "Reflection compacts and discards"). A window of
 * raw episodic records is distilled into a few semantic lessons, then the raw window is discarded from
 * the in-memory log (`OutcomeLog.prune`), so the episodic stream never grows unbounded and can never
 * be loaded wholesale into a prompt. Top-K retrieval is untouched: it reads lessons, and the lessons
 * this produces are added to the same `LessonStore` retrieval already draws from, so nothing
 * retrievable is lost — the raw records are replaced by their distillation, not deleted outright.
 *
 * The distiller is INJECTED. The default (`heuristicDistiller`) is non-LLM and deterministic —
 * grouping deaths by cause and repeated skill failures into opaque lessons — so compaction can run on
 * a reflex-only overnight run with no API key. A planner-backed distiller (richer lessons authored by
 * the LLM) can replace it later without touching this seam; the clean-room boundary is intact either
 * way (opaque ids only, no game names).
 */

import type { LessonRecord, LessonStore } from "./lessons.js";
import type { OutcomeRecord } from "./outcome-log-types.js";

/** A lesson ready to add to the store (the store mints the id). */
export type DistilledLesson = Omit<LessonRecord, "id">;

/** Turns a window of raw records into distilled lessons. Must stay opaque (no game names). */
export type Distiller = (window: readonly OutcomeRecord[]) => readonly DistilledLesson[];

export interface CompactionOptions {
  /** Compact only records with `seq < beforeSeq` (keep the active fitness window intact). */
  readonly beforeSeq: number;
  /** Skip compaction until at least this many records are eligible (avoid churning tiny windows). */
  readonly minWindow?: number;
  readonly distiller?: Distiller;
}

export interface CompactionResult {
  readonly lessons: readonly DistilledLesson[];
  readonly fromSeq: number;
  readonly toSeq: number;
  /** How many raw records the window covered. */
  readonly rawCount: number;
}

const EMPTY: CompactionResult = Object.freeze({
  lessons: Object.freeze([]),
  fromSeq: 0,
  toSeq: 0,
  rawCount: 0,
});

function confidence(n: number): number {
  return Math.min(1, n / 5);
}

/**
 * The default non-LLM distiller: summarise a window into a few opaque lessons — which cause ended the
 * most lives, and which skills failed repeatedly. Only patterns seen at least twice become a lesson,
 * so a lesson reflects a real trend rather than a one-off.
 */
export function heuristicDistiller(window: readonly OutcomeRecord[]): DistilledLesson[] {
  if (window.length === 0) return [];
  const lastTick = window[window.length - 1]!.tick;
  const sourceWindow = { fromSeq: window[0]!.seq, toSeq: window[window.length - 1]!.seq };
  const deathsByCause = new Map<string, number>();
  const skillFailures = new Map<string, number>();

  for (const record of window) {
    if (record.kind === "died") {
      const cause = record.payload.cause ?? "unattributed";
      deathsByCause.set(cause, (deathsByCause.get(cause) ?? 0) + 1);
    } else if (record.kind === "skill_run" && record.payload.outcome === "failed") {
      const id = record.payload.skillId;
      skillFailures.set(id, (skillFailures.get(id) ?? 0) + 1);
    }
  }

  const lessons: DistilledLesson[] = [];
  for (const [cause, n] of deathsByCause) {
    if (n < 2) continue;
    lessons.push({
      text: `${cause} preceded ${n} deaths in this window`,
      confidence: confidence(n),
      sourceWindow,
      tick: lastTick,
    });
  }
  for (const [skillId, n] of skillFailures) {
    if (n < 2) continue;
    lessons.push({
      text: `${skillId} failed ${n} times in this window`,
      confidence: confidence(n),
      sourceWindow,
      tick: lastTick,
    });
  }
  return lessons;
}

/** Distil the eligible window into lessons (pure — does not mutate the log). */
export function compactWindow(
  records: readonly OutcomeRecord[],
  options: CompactionOptions,
): CompactionResult {
  const window = records.filter((r) => r.seq < options.beforeSeq);
  if (window.length < (options.minWindow ?? 1)) return EMPTY;
  const distiller = options.distiller ?? heuristicDistiller;
  return {
    lessons: distiller(window),
    fromSeq: window[0]!.seq,
    toSeq: window[window.length - 1]!.seq,
    rawCount: window.length,
  };
}

/**
 * Run one reflection pass: distil the eligible window, add each lesson to the store, then drop the raw
 * window from the log. Returns the result. Retrievable lessons survive; the raw records do not.
 */
export function compactInto(
  log: { all(): readonly OutcomeRecord[]; prune(beforeSeq: number): number },
  lessons: Pick<LessonStore, "add">,
  options: CompactionOptions,
): CompactionResult {
  const result = compactWindow(log.all(), options);
  if (result.rawCount === 0) return result;
  for (const lesson of result.lessons) lessons.add(lesson);
  log.prune(options.beforeSeq);
  return result;
}
