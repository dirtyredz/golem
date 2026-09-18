/**
 * Logs (ARCHITECTURE §8a.4): the episodic event log as it lands — skill runs, deaths and
 * respawns, distilled lessons, and every other record kind — one line each, newest first. The kind
 * chips are interactive multi-select filters (default all on) and a dual-aware text search filters
 * the stream live. Row text goes through the dual view; search matches opaque ids and their
 * ground-truth labels alike. Pure reader — filter/search state is local per-viewer UI state.
 */

import { useMemo, useState } from "react";

import { LOG_RECORD_KINDS, type LogRecordKind } from "../../../model/envelope.js";
import { useRecordMatcher } from "../groundtruth/record-search.js";
import { SearchBox } from "../controls/SearchBox.js";
import { FilterChips } from "../controls/FilterChips.js";
import { useDashboardStore } from "../store/dashboard-store.js";
import { LogSummary } from "./LogSummary.js";
import { PanelFrame } from "./PanelFrame.js";

export function LogsPanel() {
  const records = useDashboardStore((s) => s.records);
  const matcher = useRecordMatcher();
  const [shown, setShown] = useState<ReadonlySet<LogRecordKind>>(() => new Set(LOG_RECORD_KINDS));
  const [query, setQuery] = useState("");

  const counts = useMemo(() => {
    const map = new Map<LogRecordKind, number>();
    for (const record of records) map.set(record.kind, (map.get(record.kind) ?? 0) + 1);
    return map;
  }, [records]);

  const visible = useMemo(
    () => records.filter((r) => shown.has(r.kind) && matcher(r, query)).reverse(),
    [records, shown, query, matcher],
  );

  const toggle = (kind: LogRecordKind) =>
    setShown((prev) => {
      const next = new Set(prev);
      if (next.has(kind)) next.delete(kind);
      else next.add(kind);
      return next;
    });
  const setAll = (all: boolean) => setShown(all ? new Set(LOG_RECORD_KINDS) : new Set());

  return (
    <PanelFrame
      title="Logs"
      aside={
        <span className="muted">
          {visible.length} / {records.length}
        </span>
      }
    >
      <FilterChips
        values={LOG_RECORD_KINDS}
        counts={counts}
        active={shown}
        onToggle={toggle}
        onSetAll={setAll}
      />
      <SearchBox
        value={query}
        onChange={setQuery}
        placeholder="search logs…"
        note={`${visible.length} match${visible.length === 1 ? "" : "es"}`}
      />
      <ol className="log-list">
        {visible.map((record) => (
          <li key={record.seq} className={`log-row log-${record.kind}`}>
            <span className="log-meta">
              #{record.seq} · t{record.tick}
            </span>
            <span className={`chip chip-${record.kind}`}>{record.kind}</span>
            <span className="log-text">
              <LogSummary record={record} />
            </span>
          </li>
        ))}
      </ol>
    </PanelFrame>
  );
}
