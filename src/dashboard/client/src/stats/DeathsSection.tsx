/**
 * Deaths & respawns: the counts, the rate over wall-clock, and every `died` / `respawned` on one
 * timeline. A death's cause and source are opaque ids in the dual view — the calibration read is
 * "George died to `entity_7` before he had a name for it".
 */

import type { TooltipRow } from "../charts/ChartTooltip.js";
import { EventTimeline, type TimelineEvent } from "../charts/EventTimeline.js";
import { StatTile } from "../charts/StatTile.js";
import { DualId } from "../groundtruth/DualId.js";
import { elapsed } from "./format.js";
import { useLifeEvents, useRunClock, type LifeEvent } from "./series.js";
import { StatSection } from "./StatSection.js";
import { useStatsSummary } from "./summary.js";

function rowsFor(event: LifeEvent): TooltipRow[] {
  const { record } = event;
  const rows: TooltipRow[] = [{ label: record.kind, value: `tick ${record.tick}` }];
  if (record.kind === "died") {
    const p = record.payload;
    if (p.cause) rows.push({ label: "cause", value: <DualId id={p.cause} /> });
    if (p.source.kind === "entity")
      rows.push({ label: "from", value: <DualId id={p.source.type} /> });
    if (p.source.kind === "block") rows.push({ label: "at", value: <DualId id={p.source.type} /> });
    for (const stat of p.statsAtDeath) {
      rows.push({
        label: <DualId id={stat.id} />,
        value: stat.max === undefined ? stat.value : `${stat.value} / ${stat.max}`,
      });
    }
  }
  return rows;
}

export function DeathsSection() {
  const summary = useStatsSummary();
  const events = useLifeEvents();
  const clock = useRunClock();

  const spanMs = clock.endMs - clock.startMs;
  const perHour = spanMs > 0 ? summary.deaths / (spanMs / 3_600_000) : 0;
  const lastDeath = [...events].reverse().find((e) => e.record.kind === "died");
  const timeline: TimelineEvent[] = events.map((e) => ({
    at: e.x,
    kind: e.record.kind,
    rows: rowsFor(e),
  }));

  return (
    <StatSection title="Deaths & respawns" note={`run ${elapsed(spanMs)}`}>
      <div className="tiles">
        <StatTile label="Deaths" value={summary.deaths} note={`${summary.respawns} respawns`} />
        <StatTile
          label="Deaths per hour"
          value={perHour.toFixed(1)}
          note={spanMs > 0 ? "over the run so far" : "no elapsed time yet"}
        />
        <StatTile
          label="Last death"
          value={
            lastDeath && lastDeath.record.kind === "died" && lastDeath.record.payload.cause ? (
              <DualId id={lastDeath.record.payload.cause} />
            ) : (
              "—"
            )
          }
          note={
            lastDeath ? `at ${elapsed(lastDeath.x)} · tick ${lastDeath.record.tick}` : "none yet"
          }
        />
      </div>
      {events.length > 0 ? (
        <EventTimeline
          events={timeline}
          domain={[0, Math.max(spanMs, 1)]}
          xFormat={elapsed}
          title="deaths and respawns over the run"
        />
      ) : (
        <p className="muted">No deaths yet.</p>
      )}
    </StatSection>
  );
}
