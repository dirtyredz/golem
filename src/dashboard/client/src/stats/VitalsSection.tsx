/**
 * Vitals: one tile per stat in the live sample — current reading, delta vs. a minute ago, and
 * a sparkline over the kept samples — plus what George is carrying. Every id is the dual view;
 * the stat's meaning ("health") is the legend's, never the agent's (ADR-017).
 */

import { DualId } from "../groundtruth/DualId.js";
import { Sparkline } from "../charts/Sparkline.js";
import { StatTile, type TileDelta } from "../charts/StatTile.js";
import { useDashboardStore } from "../store/dashboard-store.js";
import { clockTime } from "./format.js";
import { useVitalsHistory, type VitalTrend } from "./series.js";
import { StatSection } from "./StatSection.js";

function deltaFor(trend: VitalTrend): TileDelta | undefined {
  const change = trend.current - trend.previous;
  if (trend.values.length < 2) return undefined;
  if (change === 0) return { text: "±0", tone: "neutral" };
  return { text: `${change > 0 ? "+" : ""}${change}`, tone: change > 0 ? "good" : "bad" };
}

export function VitalsSection() {
  const sample = useDashboardStore((s) => s.sample);
  const trends = useVitalsHistory();

  return (
    <StatSection
      title="Vitals"
      note={sample ? `${trends[0]?.values.length ?? 0} samples · vs 1 min ago` : undefined}
    >
      {sample ? (
        <div className="tiles">
          {trends.map((trend) => (
            <StatTile
              key={trend.id}
              label={<DualId id={trend.id} />}
              value={trend.max === undefined ? trend.current : `${trend.current} / ${trend.max}`}
              delta={deltaFor(trend)}
              trend={
                <Sparkline
                  values={trend.values}
                  domain={trend.max === undefined ? undefined : [0, trend.max]}
                  labels={trend.wallClocks.map(clockTime)}
                  format={(v) => (trend.max === undefined ? String(v) : `${v} / ${trend.max}`)}
                />
              }
            />
          ))}
        </div>
      ) : (
        <p className="muted">Waiting for the live lane…</p>
      )}

      {sample && sample.resources.length > 0 ? (
        <ul className="inline-list carried">
          {sample.resources.map((r) => (
            <li key={r.item}>
              <DualId id={r.item} /> ×{r.count}
            </li>
          ))}
        </ul>
      ) : sample ? (
        <p className="muted">Nothing carried.</p>
      ) : null}
    </StatSection>
  );
}
