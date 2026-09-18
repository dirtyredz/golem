/**
 * The read-only JSON endpoints, typed against `src/dashboard/model/api.ts`. The API base is
 * fixed at build time (`VITE_DASHBOARD_API_BASE`, default `/api`) and is same-origin.
 */

import {
  API_ROUTES,
  type DashboardClientConfig,
  type GroundTruthLegend,
  type LogSnapshot,
} from "../../../model/api.js";

export const API_BASE: string = (import.meta.env.VITE_DASHBOARD_API_BASE ?? "/api").replace(
  /\/+$/,
  "",
);

async function getJson<T>(path: string): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, { headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
  return (await response.json()) as T;
}

export const fetchConfig = () => getJson<DashboardClientConfig>(API_ROUTES.config);
export const fetchLog = () => getJson<LogSnapshot>(API_ROUTES.log);
export const fetchGroundTruth = () => getJson<GroundTruthLegend>(API_ROUTES.groundtruth);
