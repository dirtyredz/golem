/**
 * The one-line rendering of a single log record for the Logs panel — the per-kind switch that
 * turns a record's payload into human text, with opaque ids annotated through the dual view.
 * Split out of `LogsPanel` so the panel holds only filter/search state (STRUCTURE.md: keep the
 * dashboard a set of small reader components).
 */

import type { LogRecord } from "../../../model/envelope.js";
import { DualId } from "../groundtruth/DualId.js";
import { DualText } from "../groundtruth/DualText.js";

export function LogSummary({ record }: { readonly record: LogRecord }) {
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
