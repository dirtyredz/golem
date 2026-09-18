/**
 * The JSON snapshot routes: config, log, ground-truth legend. All GET; all pure reads over the
 * sources and the privileged `GroundTruthView`.
 */

import { Router } from "express";

import type { GroundTruthView } from "../../adapter/groundtruth.js";
import {
  API_ROUTES,
  type DashboardClientConfig,
  type GroundTruthLegend,
  type LogSnapshot,
} from "../model/api.js";
import type { LogSource } from "./sources.js";

export interface ApiRouteDeps {
  readonly log: LogSource;
  readonly groundTruth: GroundTruthView;
  readonly viewportUrl: string;
}

export function createApiRouter(deps: ApiRouteDeps): Router {
  const router = Router();

  router.get(API_ROUTES.config, (_req, res) => {
    const body: DashboardClientConfig = {
      viewportUrl: deps.viewportUrl,
      worldId: deps.groundTruth.worldId,
    };
    res.json(body);
  });

  router.get(API_ROUTES.log, (_req, res) => {
    const body: LogSnapshot = { records: deps.log.snapshot() };
    res.json(body);
  });

  router.get(API_ROUTES.groundtruth, (_req, res) => {
    const body: GroundTruthLegend = {
      worldId: deps.groundTruth.worldId,
      entries: deps.groundTruth.entries().map(({ id, real }) => ({ id, real: real.key })),
    };
    res.json(body);
  });

  return router;
}
