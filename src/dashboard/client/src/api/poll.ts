/**
 * Snapshot polling fallback for live updates. When SSE is buffered by a proxy (Cloudflare buffers
 * `text/event-stream`, so `GET /stream` delivers nothing through a quick tunnel) the plain JSON
 * `GET /log` still works, so we poll it and merge any records newer than what the store holds.
 * Dedup is strict by `seq` in the store, so SSE and this poll can never double-count. Bootstrap
 * starts this only when SSE proves unreachable, and stops it if SSE begins delivering.
 */

import { useDashboardStore } from "../store/dashboard-store.js";
import { fetchLog } from "./endpoints.js";

/** How often to re-poll the snapshot while the fallback is active. */
export const POLL_INTERVAL_MS = 4000;

export function startLogPolling(intervalMs: number = POLL_INTERVAL_MS): () => void {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const poll = async (): Promise<void> => {
    try {
      const snapshot = await fetchLog();
      if (stopped) return;
      useDashboardStore.getState().mergeRecords(snapshot.records);
    } catch (err: unknown) {
      console.error("dashboard: log poll failed", err);
    } finally {
      if (!stopped) timer = setTimeout(() => void poll(), intervalMs);
    }
  };

  timer = setTimeout(() => void poll(), intervalMs);

  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
  };
}
