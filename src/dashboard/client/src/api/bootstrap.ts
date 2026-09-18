/**
 * Startup: hydrate the store from the JSON snapshot (`/config`, `/groundtruth`, `/log`) so panels
 * render real data with no SSE at all, then open the SSE stream as a low-latency enhancement. If
 * SSE never delivers a record (a proxy buffering `text/event-stream`) or it errors, fall back to
 * polling the snapshot; the poll stands down again if SSE starts delivering. Runs once per mount
 * of `App`.
 */

import { useEffect } from "react";

import { useDashboardStore } from "../store/dashboard-store.js";
import { fetchConfig, fetchGroundTruth, fetchLog } from "./endpoints.js";
import { startLogPolling } from "./poll.js";
import { openStream } from "./stream.js";

/** How long to wait for SSE to deliver a record before assuming it is buffered and polling. */
const SSE_GRACE_MS = 6000;

export function useDashboardBootstrap(): void {
  const setConfig = useDashboardStore((s) => s.setConfig);
  const setLegend = useDashboardStore((s) => s.setLegend);
  const setConnection = useDashboardStore((s) => s.setConnection);
  const mergeRecords = useDashboardStore((s) => s.mergeRecords);

  useEffect(() => {
    let cancelled = false;
    let sawSseRecord = false;
    let stopPoll: (() => void) | undefined;

    const startFallback = () => {
      if (cancelled || stopPoll) return;
      stopPoll = startLogPolling();
    };

    // Hydrate from the snapshot: panels render from this alone, before/without any SSE.
    void Promise.all([fetchConfig(), fetchGroundTruth(), fetchLog()])
      .then(([config, legend, snapshot]) => {
        if (cancelled) return;
        setConfig(config);
        setLegend(legend.entries);
        mergeRecords(snapshot.records);
      })
      .catch((err: unknown) => {
        console.error("dashboard: bootstrap failed", err);
        if (!cancelled) setConnection("error");
      });

    // SSE is an enhancement, not the source of truth.
    const close = openStream({
      onRecordActivity: () => {
        sawSseRecord = true;
        if (stopPoll) {
          stopPoll();
          stopPoll = undefined;
        }
      },
      onError: startFallback,
    });

    // If SSE has delivered nothing within the grace window, assume it is buffered and poll.
    const graceTimer = setTimeout(() => {
      if (!sawSseRecord) startFallback();
    }, SSE_GRACE_MS);

    return () => {
      cancelled = true;
      clearTimeout(graceTimer);
      stopPoll?.();
      close();
    };
  }, [setConfig, setLegend, setConnection, mergeRecords]);
}
