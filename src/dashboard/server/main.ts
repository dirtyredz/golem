/**
 * Entrypoint: `npm run dashboard`. Wires the sample sources and the stub ground-truth view into
 * the read-only app and listens. Swapping the sample sources for a real `data/runtime/` tail and
 * the stub view for the persisted label table happens here and only here (docs/BACKLOG.md).
 *
 * Runs standalone — the agent never imports this.
 */

import { createStubGroundTruth } from "../groundtruth/stub-groundtruth.js";
import { SAMPLE_LABELS, SAMPLE_WORLD_ID } from "../sample/labels.js";
import { createSampleSources } from "../sample/sources.js";
import { createDashboardApp } from "./app.js";
import { loadServerConfig } from "./config.js";

const config = loadServerConfig();
const sources = createSampleSources({
  recordIntervalMs: config.sampleRecordIntervalMs,
  sampleIntervalMs: config.sampleStatIntervalMs,
});
const groundTruth = createStubGroundTruth(SAMPLE_WORLD_ID, SAMPLE_LABELS);

const app = createDashboardApp({ config, sources, groundTruth });
const server = app.listen(config.port, config.host, () => {
  console.log(
    `golem dashboard: listening on http://${config.host}:${config.port} (api ${config.apiBase}, sample data)`,
  );
});

function shutdown(): void {
  sources.close();
  server.close(() => process.exit(0));
}
process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
