/**
 * The SSE client for `GET <apiBase>/stream`. `EventSource` reconnects on its own and resends
 * `Last-Event-ID`, so the server replays only what was missed. Feeds the store, and reports
 * liveness to its caller so a buffering proxy (Cloudflare buffers `text/event-stream`) can be
 * detected and worked around with the snapshot poll fallback — see `./poll.ts`, wired in bootstrap.
 */

import type { LogRecord } from "../../../model/envelope.js";
import type { StatSample } from "../../../model/live.js";
import { API_ROUTES } from "../../../model/api.js";
import { useDashboardStore } from "../store/dashboard-store.js";
import { API_BASE } from "./endpoints.js";

/** Liveness callbacks so the caller can tell whether SSE is actually delivering through a proxy. */
export interface StreamHooks {
  /** A `record` event was received — SSE is delivering, the poll fallback can stand down. */
  readonly onRecordActivity?: () => void;
  /** The stream errored (reconnecting or closed) — the poll fallback should take over. */
  readonly onError?: () => void;
}

export function openStream(hooks: StreamHooks = {}): () => void {
  const { appendRecord, setSample, setConnection } = useDashboardStore.getState();
  const source = new EventSource(`${API_BASE}${API_ROUTES.stream}`);

  source.addEventListener("open", () => setConnection("live"));
  source.addEventListener("error", () => {
    setConnection(source.readyState === EventSource.CLOSED ? "error" : "reconnecting");
    hooks.onError?.();
  });
  source.addEventListener("record", (event) => {
    appendRecord(JSON.parse((event as MessageEvent<string>).data) as LogRecord);
    hooks.onRecordActivity?.();
  });
  source.addEventListener("stat_sample", (event) => {
    setSample(JSON.parse((event as MessageEvent<string>).data) as StatSample);
  });

  return () => source.close();
}
