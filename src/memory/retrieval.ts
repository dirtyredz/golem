/**
 * Top-K retrieval — the bounded lookup that keeps the planner's context flat (ADR-006). Given a
 * goal (opaque text), it returns the few most relevant lessons and skill signatures, never the
 * whole store. Keyword-first: the opaque ids and words in the goal are matched against the ids and
 * words in each candidate; vector retrieval is deferred (docs/BACKLOG.md, P4).
 *
 * Pure functions: the same inputs always give the same ranking, so the prompt assembled from them
 * is deterministic and its size depends only on K, not on how much has been learned.
 */

import type { LessonRecord } from "./lessons.js";

/** The minimum a candidate must expose to be scored: an id and some searchable text. */
export interface Retrievable {
  readonly id: string;
  readonly text: string;
}

const TOKEN = /[a-z0-9_]+/g;

/** Lowercase word/id tokens. `entity_7`, `block_142`, and plain words all tokenize cleanly. */
export function tokenize(text: string): Set<string> {
  const out = new Set<string>();
  for (const match of text.toLowerCase().matchAll(TOKEN)) out.add(match[0]);
  return out;
}

/**
 * Overlap score: how many of the query's tokens appear in the candidate, weighted so a rarer,
 * longer token (an opaque id like `entity_7`) counts for more than a common short word. Zero when
 * nothing overlaps.
 */
export function score(queryTokens: Set<string>, candidate: string): number {
  const candidateTokens = tokenize(candidate);
  let total = 0;
  for (const token of queryTokens) {
    if (candidateTokens.has(token)) total += Math.min(token.length, 8);
  }
  return total;
}

/** Rank `candidates` against `query`, drop zero-score ones, return the top `k`. */
export function retrieve<T extends Retrievable>(
  query: string,
  candidates: readonly T[],
  k: number,
): readonly T[] {
  if (k <= 0) return [];
  const queryTokens = tokenize(query);
  return candidates
    .map((candidate) => ({ candidate, s: score(queryTokens, candidate.text) }))
    .filter((entry) => entry.s > 0)
    .sort((a, b) => b.s - a.s)
    .slice(0, k)
    .map((entry) => entry.candidate);
}

/** Convenience: retrieve lessons for a goal (a lesson's `text` is what it matches on). */
export function retrieveLessons(
  goal: string,
  lessons: readonly LessonRecord[],
  k: number,
): readonly LessonRecord[] {
  return retrieve(
    goal,
    lessons.map((l) => ({ ...l, text: l.text })),
    k,
  );
}
