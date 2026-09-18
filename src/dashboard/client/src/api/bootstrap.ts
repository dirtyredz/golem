/**
 * Startup: load the runtime config and the ground-truth legend, then open the stream. Runs once
 * per mount of `App`.
 */

import { useEffect } from "react";

import { useDashboardStore } from "../store/dashboard-store.js";
import { fetchConfig, fetchGroundTruth } from "./endpoints.js";
import { openStream } from "./stream.js";

export function useDashboardBootstrap(): void {
  const setConfig = useDashboardStore((s) => s.setConfig);
  const setLegend = useDashboardStore((s) => s.setLegend);
  const setConnection = useDashboardStore((s) => s.setConnection);

  useEffect(() => {
    let cancelled = false;
    void Promise.all([fetchConfig(), fetchGroundTruth()])
      .then(([config, legend]) => {
        if (cancelled) return;
        setConfig(config);
        setLegend(legend.entries);
      })
      .catch((err: unknown) => {
        console.error("dashboard: bootstrap failed", err);
        if (!cancelled) setConnection("error");
      });
    const close = openStream();
    return () => {
      cancelled = true;
      close();
    };
  }, [setConfig, setLegend, setConnection]);
}
