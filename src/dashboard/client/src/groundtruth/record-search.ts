/**
 * Dual-aware free-text search over log records. A record's opaque ids are expanded with their
 * ground-truth label (the legend) and George's learned lesson ids, so a search for "creeper"
 * matches `entity_7` when the legend maps `entity_7 = creeper`. Read-only: the legend never travels
 * back toward the agent (same privileged un-relabel as the dual view, ADR-016 fork 4).
 */

import { useCallback } from "react";

import type { OpaqueId } from "../../../../adapter/index.js";
import type { LogRecord } from "../../../model/envelope.js";
import { OPAQUE_ID_PATTERN } from "../../../groundtruth/opaque-text.js";
import { useDashboardStore } from "../store/dashboard-store.js";
import { useLearnedLabels } from "./use-dual-view.js";

/** Build the haystack for one record: its kind + payload, with every opaque id un-relabelled. */
function searchableText(
  record: LogRecord,
  legend: ReadonlyMap<OpaqueId, string>,
  learned: ReadonlyMap<OpaqueId, readonly string[]>,
): string {
  const base = `${record.kind} ${JSON.stringify(record.payload)}`;
  const expansions: string[] = [];
  for (const match of base.matchAll(OPAQUE_ID_PATTERN)) {
    const id = match[0] as OpaqueId;
    const real = legend.get(id);
    if (real) expansions.push(real);
    const lessons = learned.get(id);
    if (lessons) expansions.push(...lessons);
  }
  return `${base} ${expansions.join(" ")}`.toLowerCase();
}

/**
 * Returns a matcher `(record, query) => boolean`. An empty/whitespace query matches everything.
 * The matcher resolves opaque ids against both the legend and the learned labels.
 */
export function useRecordMatcher(): (record: LogRecord, query: string) => boolean {
  const legend = useDashboardStore((s) => s.legend);
  const learned = useLearnedLabels();
  return useCallback(
    (record, query) => {
      const needle = query.trim().toLowerCase();
      if (needle === "") return true;
      return searchableText(record, legend, learned).includes(needle);
    },
    [legend, learned],
  );
}
