/**
 * The card renderings for the Decisions panel: a decision (goal + why + skill + outcome, with the
 * rationale collapsible) and a ratchet revert. Split out of `DecisionsPanel` so the panel holds
 * only filter/search/collapse state. Text is rendered through the dual view.
 */

import type { DecisionRecord, LogRecord, RevertRecord } from "../../../model/envelope.js";
import { DualText } from "../groundtruth/DualText.js";

type SkillOutcome = { readonly outcome: string; readonly reason?: string } | undefined;

/** The first `skill_run` of the decision's skill that follows it in the log. */
export function outcomeAfter(
  records: readonly LogRecord[],
  decision: DecisionRecord,
): SkillOutcome {
  const skillId = decision.payload.skill?.id;
  if (skillId === undefined) return undefined;
  for (const record of records) {
    if (record.seq <= decision.seq || record.kind !== "skill_run") continue;
    if (record.payload.skillId !== skillId) continue;
    return record.payload.reason === undefined
      ? { outcome: record.payload.outcome }
      : { outcome: record.payload.outcome, reason: record.payload.reason };
  }
  return undefined;
}

export function DecisionCard({
  record,
  outcome,
  expanded,
  onToggle,
}: {
  readonly record: DecisionRecord;
  readonly outcome: SkillOutcome;
  readonly expanded: boolean;
  readonly onToggle: () => void;
}) {
  const p = record.payload;
  return (
    <article className="card">
      <header className="card-header">
        <span className={`chip chip-${p.trigger}`}>{p.trigger.replaceAll("_", " ")}</span>
        <span className="muted">
          #{record.seq} · tick {record.tick} · {p.model} · ${p.costUsd.toFixed(4)}
        </span>
      </header>
      <p className="card-goal">
        <button
          type="button"
          className="card-toggle"
          onClick={onToggle}
          aria-expanded={expanded}
          title={expanded ? "hide rationale" : "show rationale"}
        >
          {expanded ? "▾" : "▸"}
        </button>
        <DualText text={p.goal} />
      </p>
      {expanded ? (
        <p className="card-why">
          <DualText text={p.rationale} />
        </p>
      ) : null}
      <footer className="card-footer">
        <span>
          {p.skill ? (
            <>
              {p.skill.mode} <code>{p.skill.id}</code>
            </>
          ) : (
            <span className="muted">no skill</span>
          )}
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

export function RevertCard({ record }: { readonly record: RevertRecord }) {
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
