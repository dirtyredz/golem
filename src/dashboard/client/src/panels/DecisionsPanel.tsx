/**
 * Decisions (ARCHITECTURE §8a.3): the LLM decision stream — each goal chosen and WHY, the skill
 * selected or authored (with the outcome of its next run), and reverts fired by the ratchet.
 * Newest first. Each decision's rationale collapses to a compact summary by default (the stub
 * repeats goals, so collapsed reads better) and expands on click; a global toggle expands/collapses
 * all. A trigger multi-select and a dual-aware text search filter the stream. Reverts always show,
 * subject to search. Pure reader — filter/search/collapse are local per-viewer UI state.
 */

import { useMemo, useState } from "react";

import type { DecisionRecord, RevertRecord } from "../../../model/envelope.js";
import { DECISION_TRIGGERS, type DecisionTrigger } from "../../../model/payloads.js";
import { useRecordMatcher } from "../groundtruth/record-search.js";
import { FilterChips } from "../controls/FilterChips.js";
import { SearchBox } from "../controls/SearchBox.js";
import { useDashboardStore } from "../store/dashboard-store.js";
import { DecisionCard, RevertCard, outcomeAfter } from "./DecisionCard.js";
import { PanelFrame } from "./PanelFrame.js";

export function DecisionsPanel() {
  const records = useDashboardStore((s) => s.records);
  const matcher = useRecordMatcher();
  const [shownTriggers, setShownTriggers] = useState<ReadonlySet<DecisionTrigger>>(
    () => new Set(DECISION_TRIGGERS),
  );
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState<ReadonlySet<number>>(new Set());

  const counts = useMemo(() => {
    const map = new Map<DecisionTrigger, number>();
    for (const record of records) {
      if (record.kind === "decision")
        map.set(record.payload.trigger, (map.get(record.payload.trigger) ?? 0) + 1);
    }
    return map;
  }, [records]);

  const items = useMemo(
    () =>
      records
        .filter((r): r is DecisionRecord | RevertRecord => {
          if (r.kind === "revert") return matcher(r, query);
          if (r.kind === "decision")
            return shownTriggers.has(r.payload.trigger) && matcher(r, query);
          return false;
        })
        .reverse(),
    [records, shownTriggers, query, matcher],
  );

  const decisionSeqs = useMemo(
    () => items.filter((r) => r.kind === "decision").map((r) => r.seq),
    [items],
  );
  const allExpanded = decisionSeqs.length > 0 && decisionSeqs.every((seq) => expanded.has(seq));

  const toggleTrigger = (trigger: DecisionTrigger) =>
    setShownTriggers((prev) => {
      const next = new Set(prev);
      if (next.has(trigger)) next.delete(trigger);
      else next.add(trigger);
      return next;
    });
  const toggleRow = (seq: number) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(seq)) next.delete(seq);
      else next.add(seq);
      return next;
    });

  return (
    <PanelFrame
      title="Decisions"
      aside={
        <span className="panel-aside-row">
          <button
            type="button"
            className="filters-link"
            onClick={() => setExpanded(allExpanded ? new Set() : new Set(decisionSeqs))}
            disabled={decisionSeqs.length === 0}
          >
            {allExpanded ? "collapse all" : "expand all"}
          </button>
          <span className="muted">{items.length} shown</span>
        </span>
      }
    >
      <FilterChips
        values={DECISION_TRIGGERS}
        counts={counts}
        active={shownTriggers}
        onToggle={toggleTrigger}
        onSetAll={(all) => setShownTriggers(all ? new Set(DECISION_TRIGGERS) : new Set())}
        label={(trigger) => trigger.replaceAll("_", " ")}
      />
      <SearchBox
        value={query}
        onChange={setQuery}
        placeholder="search goals & rationale…"
        note={`${items.length} match${items.length === 1 ? "" : "es"}`}
      />
      {items.length === 0 ? <p className="muted">No decisions match.</p> : null}
      {items.map((record) =>
        record.kind === "decision" ? (
          <DecisionCard
            key={record.seq}
            record={record}
            outcome={outcomeAfter(records, record)}
            expanded={expanded.has(record.seq)}
            onToggle={() => toggleRow(record.seq)}
          />
        ) : (
          <RevertCard key={record.seq} record={record} />
        ),
      )}
    </PanelFrame>
  );
}
