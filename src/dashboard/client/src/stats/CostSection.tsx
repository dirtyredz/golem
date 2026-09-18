/**
 * Token / cost burn: the planner's cumulative spend over wall-clock (a step per LLM call — the
 * ADR-006 promise made visible: flat per-call cost, so the curve should be a straight staircase,
 * not a bend), with the token split and the per-decision average beside it.
 */

import { LineChart } from "../charts/LineChart.js";
import { StatTile } from "../charts/StatTile.js";
import { useDashboardStore } from "../store/dashboard-store.js";
import { compact, elapsed, usd, usdTick } from "./format.js";
import { useCostCurve } from "./series.js";
import { StatSection } from "./StatSection.js";
import { useStatsSummary } from "./summary.js";

export function CostSection() {
  const sample = useDashboardStore((s) => s.sample);
  const summary = useStatsSummary();
  const curve = useCostCurve();

  const totalCost = sample?.costUsd ?? summary.costUsd;
  const tokens = summary.tokens.input + summary.tokens.output;
  const perDecision = summary.decisions > 0 ? summary.costUsd / summary.decisions : 0;

  return (
    <StatSection title="Token / cost burn" note="cumulative over the run">
      <div className="tiles">
        <StatTile
          label="Cost"
          value={usd(totalCost)}
          note={`${summary.decisions} decisions · ${usd(perDecision)} each`}
        />
        <StatTile
          label="Tokens"
          value={compact(tokens)}
          note={`in ${compact(summary.tokens.input)} · out ${compact(summary.tokens.output)} · cached ${compact(summary.tokens.cached)}`}
        />
      </div>
      {curve.length > 0 ? (
        <LineChart
          series={[
            {
              name: "cost",
              color: "var(--series-1)",
              points: curve.map((p) => ({ x: p.x, y: p.cumulative })),
            },
          ]}
          step
          height={120}
          xFormat={elapsed}
          yFormat={usdTick}
          yDomain={[0, Math.max(totalCost, curve.at(-1)?.cumulative ?? 0) * 1.1 || 0.001]}
          title="cumulative planner cost over the run"
        />
      ) : (
        <p className="muted">No decisions yet.</p>
      )}
    </StatSection>
  );
}
