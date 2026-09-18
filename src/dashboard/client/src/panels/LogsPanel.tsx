/**
 * Logs (ARCHITECTURE §8a.4): the episodic event log as it lands — skill runs, deaths and
 * respawns, distilled lessons, and every other record kind — one line each, newest first, with
 * a kind filter. Text goes through the dual view.
 */

import { useMemo, useState } from "react";

import { LOG_RECORD_KINDS, type LogRecord, type LogRecordKind } from "../../../model/envelope.js";
import { DualId } from "../groundtruth/DualId.js";
import { DualText } from "../groundtruth/DualText.js";
import { useDashboardStore } from "../store/dashboard-store.js";
import { PanelFrame } from "./PanelFrame.js";

function Summary({ record }: { readonly record: LogRecord }) {
  switch (record.kind) {
    case "decision":
      return <DualText text={`${record.payload.trigger}: ${record.payload.goal}`} />;
    case "skill_run": {
      const p = record.payload;
      return (
        <>
          <code>{p.skillId}</code> {p.outcome}
          {p.reason ? ` (${p.reason})` : ""} · {p.durationMs} ms
          {p.retries > 0 ? ` · ${p.retries} retries` : ""} ·{" "}
          <DualText text={JSON.stringify(p.args)} />
        </>
      );
    }
    case "revert":
      return (
        <>
          <code>{record.payload.subject.id}</code> v{record.payload.fromVersion} → v
          {record.payload.toVersion} ({record.payload.trigger.replaceAll("_", " ")})
        </>
      );
    case "lesson":
      return (
        <>
          <strong>{record.payload.lessonId}</strong> ({Math.round(record.payload.confidence * 100)}
          %): <DualText text={record.payload.text} />
        </>
      );
    case "died": {
      const p = record.payload;
      return (
        <>
          died
          {p.cause ? (
            <>
              {" "}
              of <DualId id={p.cause} />
            </>
          ) : null}
          {p.source.kind === "entity" ? (
            <>
              {" "}
              from <DualId id={p.source.type} />
            </>
          ) : null}
          {p.source.kind === "block" ? (
            <>
              {" "}
              at <DualId id={p.source.type} />
            </>
          ) : null}{" "}
          at ({p.position.x}, {p.position.y}, {p.position.z})
        </>
      );
    }
    case "respawned":
      return (
        <>
          respawned at ({record.payload.position.x}, {record.payload.position.y},{" "}
          {record.payload.position.z})
        </>
      );
    case "discovery":
      return (
        <>
          {record.payload.category}: {record.payload.discovered} / {record.payload.total}
        </>
      );
    case "throughput":
      return (
        <>
          epoch {record.payload.epoch}: {record.payload.progressPerEffort.toFixed(2)}
        </>
      );
    default:
      return null;
  }
}

export function LogsPanel() {
  const records = useDashboardStore((s) => s.records);
  const [hidden, setHidden] = useState<ReadonlySet<LogRecordKind>>(new Set());
  const visible = useMemo(
    () => records.filter((r) => !hidden.has(r.kind)).reverse(),
    [records, hidden],
  );

  const toggle = (kind: LogRecordKind) =>
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(kind)) next.delete(kind);
      else next.add(kind);
      return next;
    });

  return (
    <PanelFrame
      title="Logs"
      aside={
        <span className="muted">
          {visible.length} / {records.length}
        </span>
      }
    >
      <div className="filters">
        {LOG_RECORD_KINDS.map((kind) => (
          <button
            key={kind}
            type="button"
            className={`chip chip-${kind} ${hidden.has(kind) ? "chip-off" : ""}`}
            onClick={() => toggle(kind)}
            aria-pressed={!hidden.has(kind)}
          >
            {kind}
          </button>
        ))}
      </div>
      <ol className="log-list">
        {visible.map((record) => (
          <li key={record.seq} className={`log-row log-${record.kind}`}>
            <span className="log-meta">
              #{record.seq} · t{record.tick}
            </span>
            <span className={`chip chip-${record.kind}`}>{record.kind}</span>
            <span className="log-text">
              <Summary record={record} />
            </span>
          </li>
        ))}
      </ol>
    </PanelFrame>
  );
}
