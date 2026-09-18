/**
 * Server configuration from the environment. The target is localhost on the machine George runs
 * on (ADR-018) — the defaults say so — but nothing is hard-wired: bind host/port, the viewport
 * URL, the API base, and the client dir are all overridable.
 *
 * Parsed once at startup; never echoed back to a client (only `viewportUrl` and `worldId` are
 * exposed via `GET /api/config`).
 */

import { isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";

export interface DashboardServerConfig {
  /** Interface to bind. Loopback by default. */
  readonly host: string;
  readonly port: number;
  /** URL of the `src/watch/` viewport the client embeds. */
  readonly viewportUrl: string;
  /** Path prefix for the read-only API, same origin as the client. */
  readonly apiBase: string;
  /** Built client directory (`vite build` output). */
  readonly clientDir: string;
  /** SSE keep-alive comment cadence. */
  readonly keepAliveMs: number;
  /**
   * George's runtime data root (`DATA_RUNTIME_DIR`, default `<repo>/data/runtime`). The real
   * sources read `<dataDir>/<worldId>/outcome-log.jsonl` and `.../labels.json` from here.
   */
  readonly dataDir: string;
  /**
   * The world whose data to read. Optional: when unset the server auto-discovers the most recently
   * written world under `dataDir` (`DASHBOARD_WORLD_ID` to pin one).
   */
  readonly worldId: string | undefined;
}

/** `src/dashboard/server/` and `dist/dashboard/server/` sit at the same depth under the repo root. */
const REPO_ROOT = fileURLToPath(new URL("../../../", import.meta.url));

function intEnv(env: NodeJS.ProcessEnv, name: string, fallback: number): number {
  const raw = env[name];
  if (raw === undefined || raw === "") return fallback;
  const value = Number.parseInt(raw, 10);
  if (!Number.isFinite(value)) throw new Error(`${name} must be an integer, got "${raw}"`);
  return value;
}

function normalizeBase(base: string): string {
  const trimmed = base.trim().replace(/\/+$/, "");
  return trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
}

function resolveDataDir(raw: string): string {
  return isAbsolute(raw) ? raw : join(REPO_ROOT, raw);
}

export function loadServerConfig(env: NodeJS.ProcessEnv = process.env): DashboardServerConfig {
  const viewerPort = intEnv(env, "VIEWER_PORT", 3007);
  return {
    host: env.DASHBOARD_HOST || "127.0.0.1",
    port: intEnv(env, "DASHBOARD_PORT", 3008),
    viewportUrl: env.DASHBOARD_VIEWPORT_URL || `http://localhost:${viewerPort}`,
    apiBase: normalizeBase(env.DASHBOARD_API_BASE || "/api"),
    clientDir: env.DASHBOARD_CLIENT_DIR || `${REPO_ROOT}dist/dashboard-client`,
    keepAliveMs: intEnv(env, "DASHBOARD_SSE_KEEPALIVE_MS", 15000),
    dataDir: resolveDataDir(env.DATA_RUNTIME_DIR || "data/runtime"),
    worldId: env.DASHBOARD_WORLD_ID || undefined,
  };
}
