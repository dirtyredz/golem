/**
 * The read-only HTTP surface the server exposes and the client consumes. All routes are GET.
 * Paths are relative to the API base (default `/api`), which is the same origin as the client.
 */

import type { OpaqueId } from "../../adapter/index.js";
import type { LogRecord } from "./envelope.js";

/** `GET <apiBase>/config` — runtime settings the client cannot know at build time. */
export interface DashboardClientConfig {
  /** Where the `src/watch/` viewport is served; the Viewport panel embeds it. */
  readonly viewportUrl: string;
  /** The world whose ground truth the join resolves against. */
  readonly worldId: string;
}

/** `GET <apiBase>/log` — a snapshot of the outcome log, ascending by `seq`. */
export interface LogSnapshot {
  readonly records: readonly LogRecord[];
}

/** One row of the ground-truth legend, as the client sees it. */
export interface GroundTruthEntry {
  readonly id: OpaqueId;
  /** The real, un-relabeled key — the privileged datum (ADR-016 fork 4). */
  readonly real: string;
}

/** `GET <apiBase>/groundtruth` — the whole legend for the dual view. */
export interface GroundTruthLegend {
  readonly worldId: string;
  readonly entries: readonly GroundTruthEntry[];
}

export const API_ROUTES = {
  config: "/config",
  log: "/log",
  groundtruth: "/groundtruth",
  stream: "/stream",
} as const;
