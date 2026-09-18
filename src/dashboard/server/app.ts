/**
 * The express app: read-only by construction. Only GET/HEAD reach a route (everything else is
 * 405), no request body is ever parsed, errors never leak a stack, path, or env, and the only
 * files served come from the built client directory. Localhost target, no auth (ADR-018); the
 * hygiene is cheap and keeps the door open.
 */

import express, { type Express, type NextFunction, type Request, type Response } from "express";

import type { GroundTruthView } from "../../adapter/groundtruth.js";
import { API_ROUTES } from "../model/api.js";
import { createApiRouter } from "./api-routes.js";
import type { DashboardServerConfig } from "./config.js";
import type { DashboardSources } from "./sources.js";
import { createStaticClientRouter } from "./static-client.js";
import { createStreamHandler } from "./stream-route.js";

export interface DashboardAppDeps {
  readonly config: DashboardServerConfig;
  readonly sources: DashboardSources;
  readonly groundTruth: GroundTruthView;
}

const READ_METHODS = new Set(["GET", "HEAD"]);

function readOnlyGuard(req: Request, res: Response, next: NextFunction): void {
  if (!READ_METHODS.has(req.method)) {
    res.set("Allow", "GET, HEAD").status(405).json({ error: "read-only" });
    return;
  }
  next();
}

function noLeakErrorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
  console.error("dashboard: request failed", err);
  if (res.headersSent) return;
  res.status(500).json({ error: "internal" });
}

export function createDashboardApp(deps: DashboardAppDeps): Express {
  const { config, sources, groundTruth } = deps;
  const app = express();
  app.disable("x-powered-by");
  app.set("etag", false);

  app.use(readOnlyGuard);

  app.get(
    `${config.apiBase}${API_ROUTES.stream}`,
    createStreamHandler({
      log: sources.log,
      stats: sources.stats,
      keepAliveMs: config.keepAliveMs,
    }),
  );
  app.use(
    config.apiBase,
    createApiRouter({ log: sources.log, groundTruth, viewportUrl: config.viewportUrl }),
  );
  app.use(`${config.apiBase}/{*splat}`, (_req, res) => {
    res.status(404).json({ error: "not found" });
  });

  app.use(createStaticClientRouter(config.clientDir));
  app.use(noLeakErrorHandler);
  return app;
}
