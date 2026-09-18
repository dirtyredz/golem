/**
 * Entrypoint: `npm run dashboard`. Wires the REAL sources — a tail of George's on-disk outcome log
 * and the persisted label table's reverse view under `<dataDir>/<worldId>/` — into the read-only
 * app and listens. This is the swap point the first cut left for the emissions to land
 * (docs/BACKLOG.md "Wire real sources"); the stub `src/dashboard/sample/` is no longer used here.
 *
 * Runs standalone — the agent never imports this.
 */

import { loadGroundTruthView } from "../groundtruth/real-groundtruth.js";
import { createDashboardApp } from "./app.js";
import { loadServerConfig } from "./config.js";
import { createRealSources, resolveWorldId } from "./real-sources.js";

const config = loadServerConfig();

const worldId =
  (await resolveWorldId(config.dataDir, config.worldId)) ?? config.worldId ?? "unknown";
if (worldId === "unknown") {
  console.warn(
    `golem dashboard: no world data found under ${config.dataDir} — serving an empty dashboard ` +
      `(start George to produce data, then restart the dashboard, or set DASHBOARD_WORLD_ID).`,
  );
}

const sources = createRealSources({
  dataDir: config.dataDir,
  worldId,
  log: (line) => console.log(`golem dashboard: ${line}`),
});
const groundTruth = await loadGroundTruthView(config.dataDir, worldId, (line) =>
  console.log(`golem dashboard: ${line}`),
);

const app = createDashboardApp({ config, sources, groundTruth });
const server = app.listen(config.port, config.host, () => {
  const records = sources.log.snapshot().length;
  console.log(
    `golem dashboard: listening on http://${config.host}:${config.port} (api ${config.apiBase}) ` +
      `— world ${worldId}, ${records} record${records === 1 ? "" : "s"} on disk`,
  );
});

function shutdown(): void {
  sources.close();
  server.close(() => process.exit(0));
}
process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
