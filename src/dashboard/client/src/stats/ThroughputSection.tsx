/**
 * Throughput = progress-per-effort per epoch (ADR-015: (progress × novelty) ÷ (time × effort)).
 * A column per epoch answers "is George buying progress cheaply, or grinding?"; the tooltip and
 * the table under it show the terms, so the ratio is never a number without its parts.
 */

import { ColumnChart, type ColumnItem } from "../charts/ColumnChart.js";
import { StatTile, type TileDelta } from "../charts/StatTile.js";
import { elapsed, usd } from "./format.js";
import { StatSection } from "./StatSection.js";
import { useStatsSummary } from "./summary.js";

const ratio = (v: number) => v.toFixed(2);

export function ThroughputSection() {
  const { throughput } = useStatsSummary();
  const last = throughput.at(-1);
  const previous = throughput.at(-2);

  let delta: TileDelta | undefined;
  if (last && previous) {
    const change = last.progressPerEffort - previous.progressPerEffort;
    delta =
      change === 0
        ? { text: "±0.00", tone: "neutral" }
        : { text: `${change > 0 ? "+" : ""}${ratio(change)}`, tone: change > 0 ? "good" : "bad" };
  }

  const items: ColumnItem[] = throughput.map((t) => ({
    label: `epoch ${t.epoch}`,
    value: t.progressPerEffort,
    detail: [
      { label: "progress", value: String(t.terms.progress) },
      { label: "novelty", value: ratio(t.terms.novelty) },
      { label: "time", value: elapsed(t.terms.timeMs) },
      { label: "cost", value: usd(t.terms.effort.costUsd) },
      { label: "actions", value: String(t.terms.effort.actions) },
    ],
  }));

  return (
    <StatSection title="Throughput" note="progress ÷ effort, per epoch">
      <div className="tiles">
        <StatTile
          label="Progress per effort"
          value={last ? ratio(last.progressPerEffort) : "—"}
          delta={delta}
          note={last ? `epoch ${last.epoch} · vs previous epoch` : "no epochs yet"}
        />
      </div>
      {throughput.length > 0 ? (
        <>
          <ColumnChart items={items} yFormat={ratio} title="progress per effort by epoch" />
          <table className="stat-table">
            <thead>
              <tr>
                <th>epoch</th>
                <th>progress</th>
                <th>novelty</th>
                <th>time</th>
                <th>cost</th>
                <th>actions</th>
                <th>p ÷ e</th>
              </tr>
            </thead>
            <tbody>
              {throughput.map((t) => (
                <tr key={t.epoch}>
                  <td>{t.epoch}</td>
                  <td>{t.terms.progress}</td>
                  <td>{ratio(t.terms.novelty)}</td>
                  <td>{elapsed(t.terms.timeMs)}</td>
                  <td>{usd(t.terms.effort.costUsd)}</td>
                  <td>{t.terms.effort.actions}</td>
                  <td>{ratio(t.progressPerEffort)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      ) : (
        <p className="muted">No epochs yet.</p>
      )}
    </StatSection>
  );
}
