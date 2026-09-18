/**
 * The dual-view join, client side: for one opaque id, what George knows (the id plus any lesson
 * that mentions it) beside what it really is (the legend entry). The legend is the privileged
 * un-relabel (ADR-016 fork 4) and is read-only here — it never travels back toward the agent.
 */

import { useMemo } from "react";

import type { OpaqueId } from "../../../../adapter/index.js";
import { OPAQUE_ID_PATTERN } from "../../../groundtruth/opaque-text.js";
import { useDashboardStore } from "../store/dashboard-store.js";

export interface DualView {
  readonly id: OpaqueId;
  /** The real key, or `undefined` if this world never minted the id. */
  readonly real: string | undefined;
  /** Ids of lessons that mention this id — George's own learned handle on it. */
  readonly lessons: readonly string[];
}

/**
 * id → lesson ids mentioning it, derived from the log's `lesson` records — the set of things
 * George has put a name to. Insertion order is first mention in the log.
 */
export function useLearnedLabels(): ReadonlyMap<OpaqueId, readonly string[]> {
  const records = useDashboardStore((s) => s.records);
  return useMemo(() => {
    const map = new Map<OpaqueId, string[]>();
    for (const record of records) {
      if (record.kind !== "lesson") continue;
      for (const match of record.payload.text.matchAll(OPAQUE_ID_PATTERN)) {
        const id = match[0] as OpaqueId;
        const list = map.get(id) ?? [];
        if (!list.includes(record.payload.lessonId)) list.push(record.payload.lessonId);
        map.set(id, list);
      }
    }
    return map;
  }, [records]);
}

export function useDualView(): (id: OpaqueId) => DualView {
  const legend = useDashboardStore((s) => s.legend);
  const learned = useLearnedLabels();
  return useMemo(
    () => (id: OpaqueId) => ({ id, real: legend.get(id), lessons: learned.get(id) ?? [] }),
    [legend, learned],
  );
}
