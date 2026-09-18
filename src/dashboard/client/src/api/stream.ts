/**
 * The SSE client for `GET <apiBase>/stream`. `EventSource` reconnects on its own and resends
 * `Last-Event-ID`, so the server replays only what was missed. Feeds the store; nothing else.
 */

import type { LogRecord } from "../../../model/envelope.js";
import type { StatSample } from "../../../model/live.js";
import { API_ROUTES } from "../../../model/api.js";
import { useDashboardStore } from "../store/dashboard-store.js";
import { API_BASE } from "./endpoints.js";

export function openStream(): () => void {
  const { appendRecord, setSample, setConnection } = useDashboardStore.getState();
  const source = new EventSource(`${API_BASE}${API_ROUTES.stream}`);

  source.addEventListener("open", () => setConnection("live"));
  source.addEventListener("error", () => {
    setConnection(source.readyState === EventSource.CLOSED ? "error" : "reconnecting");
  });
  source.addEventListener("record", (event) => {
    appendRecord(JSON.parse((event as MessageEvent<string>).data) as LogRecord);
  });
  source.addEventListener("stat_sample", (event) => {
    setSample(JSON.parse((event as MessageEvent<string>).data) as StatSample);
  });

  return () => source.close();
}
