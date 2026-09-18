/**
 * Deterministic-ish drifting vitals for the live lane. Cumulative cost is derived from the log
 * (sum of `decision.costUsd`) so the live lane never disagrees with the historical record.
 */

import type { LogRecord } from "../model/envelope.js";
import type { StatSample } from "../model/live.js";

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function drift(value: number, max: number, step: number): number {
  const delta = Math.round((Math.random() - 0.45) * step);
  return clamp(value + delta, 0, max);
}

export function sumDecisionCost(records: readonly LogRecord[]): number {
  let total = 0;
  for (const record of records) if (record.kind === "decision") total += record.payload.costUsd;
  return total;
}

export function nextStatSample(
  previous: StatSample | undefined,
  tick: number,
  records: readonly LogRecord[],
): StatSample {
  const prevStat = (id: string, fallback: number) =>
    previous?.stats.find((s) => s.id === id)?.value ?? fallback;
  const prevResource = (item: string, fallback: number) =>
    previous?.resources.find((r) => r.item === item)?.count ?? fallback;

  return {
    tick,
    wallClock: new Date().toISOString(),
    stats: [
      { id: "stat_3", value: drift(prevStat("stat_3", 17), 20, 3), max: 20 },
      { id: "stat_11", value: drift(prevStat("stat_11", 12), 20, 2), max: 20 },
      { id: "stat_27", value: 300, max: 300 },
    ],
    resources: [
      {
        item: "item_12",
        count: clamp(prevResource("item_12", 3) + (Math.random() < 0.3 ? 1 : 0), 0, 64),
      },
      { item: "item_77", count: prevResource("item_77", 6) },
      {
        item: "item_31",
        count: clamp(prevResource("item_31", 5) + (Math.random() < 0.5 ? 1 : 0), 0, 64),
      },
      { item: "item_204", count: 1 },
    ],
    costUsd: sumDecisionCost(records),
  };
}
