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

export interface DashboardState {
  readonly config: DashboardClientConfig | undefined;
  /** opaque id → real key; the privileged legend (ADR-016 fork 4), read-only here. */
  readonly legend: ReadonlyMap<OpaqueId, string>;
  /** Ascending by `seq`, deduplicated. */
  readonly records: readonly LogRecord[];
  readonly sample: StatSample | undefined;
  readonly connection: ConnectionState;

  setConfig(config: DashboardClientConfig): void;
  setLegend(entries: readonly { readonly id: OpaqueId; readonly real: string }[]): void;
  appendRecord(record: LogRecord): void;
  setSample(sample: StatSample): void;
  setConnection(state: ConnectionState): void;
}

export const useDashboardStore = create<DashboardState>((set) => ({
  config: undefined,
  legend: new Map(),
  records: [],
  sample: undefined,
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
  setSample: (sample) => set({ sample }),
  setConnection: (connection) => set({ connection }),
}));
