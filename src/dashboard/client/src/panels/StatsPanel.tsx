/**
 * Stats (ARCHITECTURE §8a.2): the observability stats view, composed from one section per metric
 * area under `client/src/stats/` — vitals, deaths & respawns, discovery-rate vs. ground truth,
 * token/cost burn, throughput. This file only arranges them; the numbers come from the selectors
 * in `stats/summary.ts` and `stats/series.ts`, the marks from `client/src/charts/`.
 */

import { CostSection } from "../stats/CostSection.js";
import { DeathsSection } from "../stats/DeathsSection.js";
import { DiscoverySection } from "../stats/DiscoverySection.js";
import { ThroughputSection } from "../stats/ThroughputSection.js";
import { VitalsSection } from "../stats/VitalsSection.js";
import { useDashboardStore } from "../store/dashboard-store.js";
import { PanelFrame } from "./PanelFrame.js";

export function StatsPanel() {
  const sample = useDashboardStore((s) => s.sample);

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
      <VitalsSection />
      <DeathsSection />
      <DiscoverySection />
      <CostSection />
      <ThroughputSection />
    </PanelFrame>
  );
}
