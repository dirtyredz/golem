/**
 * Discovery-rate vs. ground truth — the calibration signal (ADR-014). Two columns of the same
 * fact, as everywhere in the dashboard: what George has found (his count) against what the world
 * really holds (the probe's total per category), the rate over time, and the concrete ids he has
 * put a lesson to, each shown as `his handle = the real thing`.
 */

import type { OpaqueId } from "../../../../adapter/index.js";
import { BarRow } from "../charts/BarRow.js";
import { LineChart, type LineSeries } from "../charts/LineChart.js";
import { seriesColor } from "../charts/palette.js";
import { StatTile } from "../charts/StatTile.js";
import { DualId } from "../groundtruth/DualId.js";
import { useLearnedLabels } from "../groundtruth/use-dual-view.js";
import { elapsed, percent } from "./format.js";
import { useDiscoveryHistory } from "./series.js";
import { StatSection } from "./StatSection.js";
import { useStatsSummary } from "./summary.js";

export function DiscoverySection() {
  const summary = useStatsSummary();
  const history = useDiscoveryHistory();
  const learned = useLearnedLabels();

  const discovered = summary.discovery.reduce((n, d) => n + d.discovered, 0);
  const total = summary.discovery.reduce((n, d) => n + d.total, 0);
  const deathsSpent = summary.discovery.reduce((n, d) => n + (d.deathsToDiscover ?? 0), 0);
  const slotOf = new Map(history.map((h) => [h.category, h.slot]));
  const series: LineSeries[] = history.map((h) => ({
    name: h.category,
    color: seriesColor(h.slot),
    points: h.points.map((p) => ({ x: p.x, y: p.discovered })),
  }));
  const namedIds = [...learned.keys()] as OpaqueId[];

  return (
    <StatSection title="Discovery vs. ground truth" note="George's count · the real total">
      {summary.discovery.length === 0 ? (
        <p className="muted">No probe output yet.</p>
      ) : (
        <>
          <div className="tiles">
            <StatTile
              label="Discovered"
              value={percent(discovered, total)}
              note={`${discovered} of ${total} across ${summary.discovery.length} categories`}
            />
            <StatTile label="Deaths spent" value={deathsSpent} note="deaths it took to discover" />
            <StatTile label="Named by George" value={namedIds.length} note="ids with a lesson" />
          </div>
          {summary.discovery.map((d) => (
            <BarRow
              key={d.category}
              label={d.category}
              value={d.discovered}
              max={d.total}
              color={seriesColor(slotOf.get(d.category) ?? -1)}
              text={`${d.discovered} / ${d.total}${d.deathsToDiscover !== null ? ` · ${d.deathsToDiscover} deaths` : ""}`}
            />
          ))}
          <LineChart
            series={series}
            step
            height={120}
            xFormat={elapsed}
            yFormat={(v) => String(Math.round(v))}
            title="discovered per category over the run"
          />
        </>
      )}
      {namedIds.length > 0 ? (
        <ul className="inline-list named">
          {namedIds.map((id) => (
            <li key={id}>
              <DualId id={id} />
            </li>
          ))}
        </ul>
      ) : null}
    </StatSection>
  );
}
