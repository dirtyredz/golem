/**
 * Derives the Stats panel's numbers from the log and the live lane: deaths/respawns, token and
 * cost burn, the latest discovery row per category, the throughput series. Pure selectors over
 * store state; the panel only renders them.
 */

import { useMemo } from "react";

import type { DiscoveryPayload, ThroughputPayload } from "../../../model/payloads.js";
import { useDashboardStore } from "../store/dashboard-store.js";

export interface StatsSummary {
  readonly deaths: number;
  readonly respawns: number;
  readonly decisions: number;
  readonly tokens: { readonly input: number; readonly output: number; readonly cached: number };
  /** From the log (sum of `decision.costUsd`); the live sample carries the same running total. */
  readonly costUsd: number;
  readonly discovery: readonly DiscoveryPayload[];
  readonly throughput: readonly ThroughputPayload[];
}

export function useStatsSummary(): StatsSummary {
  const records = useDashboardStore((s) => s.records);
  return useMemo(() => {
    let deaths = 0;
    let respawns = 0;
    let decisions = 0;
    let costUsd = 0;
    const tokens = { input: 0, output: 0, cached: 0 };
    const discovery = new Map<string, DiscoveryPayload>();
    const throughput: ThroughputPayload[] = [];

    for (const record of records) {
      switch (record.kind) {
        case "died":
          deaths += 1;
          break;
        case "respawned":
          respawns += 1;
          break;
        case "decision":
          decisions += 1;
          costUsd += record.payload.costUsd;
          tokens.input += record.payload.tokens.input;
          tokens.output += record.payload.tokens.output;
          tokens.cached += record.payload.tokens.cached;
          break;
        case "discovery":
          discovery.set(record.payload.category, record.payload);
          break;
        case "throughput":
          throughput.push(record.payload);
          break;
        default:
          break;
      }
    }
    return {
      deaths,
      respawns,
      decisions,
      tokens,
      costUsd,
      discovery: [...discovery.values()],
      throughput,
    };
  }, [records]);
}
