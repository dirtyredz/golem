/**
 * The LIVE LANE (ARCHITECTURE §8b): what does not come from the historical log and rides the
 * stream instead, for the "watch right now" case. Nothing is stored only here.
 */

import type { StatReading } from "../../adapter/index.js";
import type { LogRecord } from "./envelope.js";
import type { ResourceCount } from "./payloads.js";

/**
 * A periodic sample off the live adapter snapshot + the planner's running cost counter.
 * ASSUMPTION: cadence is a fixed interval decided by whoever taps it (the composition root);
 * the dashboard treats each sample as "current" until the next one arrives.
 */
export interface StatSample {
  readonly tick: number;
  readonly wallClock: string;
  readonly stats: readonly StatReading[];
  readonly resources: readonly ResourceCount[];
  /** Cumulative planner spend since the run started. */
  readonly costUsd: number;
}

/**
 * SSE framing on `GET <apiBase>/stream`. Each server-sent event's `event:` field is the
 * discriminator and `data:` is the JSON of the matching member. Log records also carry
 * `id: <seq>` so a client can resume with `Last-Event-ID`.
 */
export type StreamMessage =
  | { readonly event: "record"; readonly data: LogRecord }
  | { readonly event: "stat_sample"; readonly data: StatSample };

export type StreamEventName = StreamMessage["event"];
