/**
 * Decisions (ARCHITECTURE §8a.3): the LLM decision stream — each goal chosen and WHY, the skill
 * selected or authored (with the outcome of its next run), and reverts fired by the ratchet.
 * Newest first. Rationale text is rendered through the dual view.
 */

import { useMemo } from "react";

import type { DecisionRecord, LogRecord, RevertRecord } from "../../../model/envelope.js";
import { DualText } from "../groundtruth/DualText.js";
import { useDashboardStore } from "../store/dashboard-store.js";
import { PanelFrame } from "./PanelFrame.js";

type SkillOutcome = { readonly outcome: string; readonly reason?: string } | undefined;

/** The first `skill_run` of the decision's skill that follows it in the log. */
function outcomeAfter(records: readonly LogRecord[], decision: DecisionRecord): SkillOutcome {
  for (const record of records) {
    if (record.seq <= decision.seq || record.kind !== "skill_run") continue;
    if (record.payload.skillId !== decision.payload.skill.id) continue;
    return record.payload.reason === undefined
      ? { outcome: record.payload.outcome }
      : { outcome: record.payload.outcome, reason: record.payload.reason };
  }
  return undefined;
}

function DecisionCard({
  record,
  outcome,
}: {
  readonly record: DecisionRecord;
  readonly outcome: SkillOutcome;
}) {
  const p = record.payload;
  return (
    <article className="card">
      <header className="card-header">
        <span className={`chip chip-${p.trigger}`}>{p.trigger.replace("_", " ")}</span>
        <span className="muted">
          #{record.seq} · tick {record.tick} · {p.model} · ${p.costUsd.toFixed(4)}
        </span>
      </header>
      <p className="card-goal">
        <DualText text={p.goal} />
      </p>
      <p className="card-why">
        <DualText text={p.rationale} />
      </p>
      <footer className="card-footer">
        <span>
          {p.skill.mode} <code>{p.skill.id}</code>
        </span>
        {outcome ? (
          <span className={`chip chip-${outcome.outcome}`}>
            {outcome.outcome}
            {outcome.reason ? ` (${outcome.reason})` : ""}
          </span>
        ) : (
          <span className="muted">not run yet</span>
        )}
      </footer>
    </article>
  );
}

function RevertCard({ record }: { readonly record: RevertRecord }) {
  const p = record.payload;
  return (
    <article className="card card-revert">
      <header className="card-header">
        <span className="chip chip-revert">revert</span>
        <span className="muted">
          #{record.seq} · tick {record.tick}
        </span>
      </header>
      <p>
        {p.subject.kind} <code>{p.subject.id}</code> v{p.fromVersion} → v{p.toVersion} because{" "}
        <em>{p.trigger.replaceAll("_", " ")}</em>; fitness {p.fitnessBefore.toFixed(2)} →{" "}
        {p.fitnessAfter.toFixed(2)}
      </p>
    </article>
  );
}

export function DecisionsPanel() {
  const records = useDashboardStore((s) => s.records);
  const items = useMemo(
    () =>
      records
        .filter(
          (r): r is DecisionRecord | RevertRecord => r.kind === "decision" || r.kind === "revert",
        )
        .reverse(),
    [records],
  );

  return (
    <PanelFrame title="Decisions" aside={<span className="muted">{items.length} shown</span>}>
      {items.length === 0 ? <p className="muted">No decisions yet.</p> : null}
      {items.map((record) =>
        record.kind === "decision" ? (
          <DecisionCard key={record.seq} record={record} outcome={outcomeAfter(records, record)} />
        ) : (
          <RevertCard key={record.seq} record={record} />
        ),
      )}
    </PanelFrame>
  );
}
