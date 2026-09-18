/**
 * Stats (ARCHITECTURE §8a.2): live vitals and resources from the `stat_sample` lane, deaths and
 * respawns, token/cost burn, discovery-rate vs. ground truth, and throughput per epoch. Every
 * opaque id is shown in the dual view. Single-hue bars only; text wears text tokens.
 */

import type { ReactNode } from "react";

import { DualId } from "../groundtruth/DualId.js";
import { useDashboardStore } from "../store/dashboard-store.js";
import { useStatsSummary } from "../stats/summary.js";
import { PanelFrame } from "./PanelFrame.js";

const usd = (value: number) => `$${value.toFixed(4)}`;

function Tile({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="tile">
      <div className="tile-label">{label}</div>
      <div className="tile-value">{value}</div>
      {note ? <div className="tile-note">{note}</div> : null}
    </div>
  );
}

function Bar({
  label,
  value,
  max,
  text,
}: {
  label: ReactNode;
  value: number;
  max: number;
  text: string;
}) {
  const pct = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  return (
    <div className="bar-row">
      <div className="bar-label">{label}</div>
      <div className="bar-track" aria-hidden="true">
        <div className="bar-fill" style={{ width: `${pct}%` }} />
      </div>
      <div className="bar-text">{text}</div>
    </div>
  );
}

export function StatsPanel() {
  const sample = useDashboardStore((s) => s.sample);
  const summary = useStatsSummary();
  const maxThroughput = Math.max(0, ...summary.throughput.map((t) => t.progressPerEffort));

  return (
    <PanelFrame
      title="Stats"
      aside={
        sample ? (
          <span className="muted">live · tick {sample.tick}</span>
        ) : (
          <span className="muted">no live sample</span>
        )
      }
    >
      <div className="tiles">
        <Tile label="Deaths" value={String(summary.deaths)} note={`${summary.respawns} respawns`} />
        <Tile label="Decisions" value={String(summary.decisions)} note="LLM calls" />
        <Tile
          label="Cost burn"
          value={usd(sample?.costUsd ?? summary.costUsd)}
          note={`${summary.tokens.input + summary.tokens.output} tokens · ${summary.tokens.cached} cached`}
        />
        <Tile
          label="Throughput"
          value={summary.throughput.at(-1)?.progressPerEffort.toFixed(2) ?? "—"}
          note="progress ÷ effort, last epoch"
        />
      </div>

      <h3>Vitals</h3>
      {sample ? (
        sample.stats.map((stat) => (
          <Bar
            key={stat.id}
            label={<DualId id={stat.id} />}
            value={stat.value}
            max={stat.max ?? stat.value}
            text={stat.max === undefined ? String(stat.value) : `${stat.value} / ${stat.max}`}
          />
        ))
      ) : (
        <p className="muted">Waiting for the live lane…</p>
      )}

      <h3>Resources</h3>
      {sample && sample.resources.length > 0 ? (
        <ul className="inline-list">
          {sample.resources.map((r) => (
            <li key={r.item}>
              <DualId id={r.item} /> ×{r.count}
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">Nothing carried.</p>
      )}

      <h3>Discovery vs. ground truth</h3>
      {summary.discovery.length > 0 ? (
        summary.discovery.map((d) => (
          <Bar
            key={d.category}
            label={d.category}
            value={d.discovered}
            max={d.total}
            text={`${d.discovered} / ${d.total}${d.deathsToDiscover !== null ? ` · ${d.deathsToDiscover} deaths` : ""}`}
          />
        ))
      ) : (
        <p className="muted">No probe output yet.</p>
      )}

      <h3>Throughput by epoch</h3>
      {summary.throughput.length > 0 ? (
        summary.throughput.map((t) => (
          <Bar
            key={t.epoch}
            label={`epoch ${t.epoch}`}
            value={t.progressPerEffort}
            max={maxThroughput}
            text={`${t.progressPerEffort.toFixed(2)} · ${usd(t.terms.effort.costUsd)} · ${t.terms.effort.actions} actions`}
          />
        ))
      ) : (
        <p className="muted">No epochs yet.</p>
      )}
    </PanelFrame>
  );
}
