/**
 * The one client store (zustand): the outcome-log records as replayed/streamed, the latest live
 * sample, the ground-truth legend, and connection state. Panels select from it; nothing writes to
 * it except the API/stream layer.
 */

import { create } from "zustand";

import type { OpaqueId } from "../../../../adapter/index.js";
import type { DashboardClientConfig } from "../../../model/api.js";
import type { LogRecord } from "../../../model/envelope.js";
import type { StatSample } from "../../../model/live.js";

export type ConnectionState = "connecting" | "live" | "reconnecting" | "error";

/** How many live samples the client keeps for the vitals trend (~6 min at the 2 s cadence). */
export const SAMPLE_HISTORY = 180;

export interface DashboardState {
  readonly config: DashboardClientConfig | undefined;
  /** opaque id → real key; the privileged legend (ADR-016 fork 4), read-only here. */
  readonly legend: ReadonlyMap<OpaqueId, string>;
  /** Ascending by `seq`, deduplicated. */
  readonly records: readonly LogRecord[];
  /** The latest live sample (`samples.at(-1)`), for the "right now" readouts. */
  readonly sample: StatSample | undefined;
  /** Recent live samples, ascending by tick, deduplicated, bounded to `SAMPLE_HISTORY`. */
  readonly samples: readonly StatSample[];
  readonly connection: ConnectionState;

  setConfig(config: DashboardClientConfig): void;
  setLegend(entries: readonly { readonly id: OpaqueId; readonly real: string }[]): void;
  appendRecord(record: LogRecord): void;
  /** Merge many records (snapshot hydrate or poll fallback), deduplicated by `seq`. */
  mergeRecords(records: readonly LogRecord[]): void;
  setSample(sample: StatSample): void;
  setConnection(state: ConnectionState): void;
}

export const useDashboardStore = create<DashboardState>((set) => ({
  config: undefined,
  legend: new Map(),
  records: [],
  sample: undefined,
  samples: [],
  connection: "connecting",

  setConfig: (config) => set({ config }),
  setLegend: (entries) => set({ legend: new Map(entries.map((e) => [e.id, e.real])) }),
  appendRecord: (record) =>
    set((state) => {
      const last = state.records.at(-1);
      if (last && record.seq <= last.seq) {
        if (state.records.some((r) => r.seq === record.seq)) return state;
        return { records: [...state.records, record].sort((a, b) => a.seq - b.seq) };
      }
      return { records: [...state.records, record] };
    }),
  mergeRecords: (incoming) =>
    set((state) => {
      if (incoming.length === 0) return state;
      const seen = new Set(state.records.map((r) => r.seq));
      const additions: LogRecord[] = [];
      for (const record of incoming) {
        if (seen.has(record.seq)) continue;
        seen.add(record.seq); // guard against duplicate seqs within `incoming` too
        additions.push(record);
      }
      if (additions.length === 0) return state;
      return { records: [...state.records, ...additions].sort((a, b) => a.seq - b.seq) };
    }),
  setSample: (sample) =>
    set((state) => {
      // A reconnect replays the source's recent window; anything at or before what we have is old.
      const last = state.samples.at(-1);
      if (last && sample.tick <= last.tick) return state;
      const samples = [...state.samples, sample].slice(-SAMPLE_HISTORY);
      return { samples, sample };
    }),
  setConnection: (connection) => set({ connection }),
}));
