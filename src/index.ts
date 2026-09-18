/**
 * golem — composition root. Wires the modules together and nothing else.
 *
 * P0 wiring: env → runner (shutdown seam, control endpoint, signals) → the Minecraft body
 * (`agent` face down the stack, `groundTruth` + body hook only to watch) → the P0 stand-in walk.
 * The planner, skills, reflex, and learning layers plug in here as their phases land.
 */

import { createMineflayerBundle } from "./mc/mineflayer-adapter.js";
import { loadRunnerConfig, startControlEndpoint } from "./runner/control.js";
import { runP0Walk } from "./runner/p0-walk.js";
import { ShutdownRegistry } from "./runner/shutdown.js";
import { installSignalHandlers } from "./runner/signals.js";
import { startViewport } from "./watch/viewport.js";

const LABEL_FLUSH_INTERVAL_MS = 30_000;

try {
  process.loadEnvFile(".env");
} catch {
  // No .env: every module falls back to its documented defaults.
}

const log = (line: string): void => console.log(`[golem ${new Date().toISOString()}] ${line}`);
const tagged =
  (tag: string) =>
  (line: string): void =>
    log(`${tag} ${line}`);

async function main(): Promise<void> {
  const shutdown = new ShutdownRegistry(tagged("[runner]"));
  installSignalHandlers(shutdown, tagged("[runner]"));

  const control = await startControlEndpoint({
    ...loadRunnerConfig(),
    log: tagged("[runner]"),
    // Like the signal handler, an external stop must exit even if `main` is wedged — e.g. still
    // awaiting the first connect while George backs off a server that isn't up yet. Run every hook,
    // then exit; do not depend on `main` reaching `whenComplete` below.
    onStop: () => shutdown.run("stop requested").finally(() => process.exit(0)),
  });
  shutdown.register("control endpoint", () => control.close());

  const bundle = await createMineflayerBundle({ log: tagged("[mc]") });
  // LIFO: the flush registered last runs first, before the link is released.
  shutdown.register("adapter close", () => bundle.agent.close());
  shutdown.register("label table flush", () => bundle.labels.persist());
  const flushTimer = setInterval(() => {
    void bundle.labels
      .persist()
      .catch((error: unknown) => log(`label flush failed: ${(error as Error).message}`));
  }, LABEL_FLUSH_INTERVAL_MS);
  shutdown.register("label flush timer", () => clearInterval(flushTimer));

  const viewport = startViewport({
    body: bundle.body,
    groundTruth: bundle.groundTruth,
    port: Number(process.env["VIEWER_PORT"] ?? 3007),
    log: tagged("[watch]"),
  });
  shutdown.register("viewport", () => viewport.close());

  const stopWalk = runP0Walk(bundle.agent, tagged("[p0]"));
  shutdown.register("p0 walk", stopWalk);

  log(`George is up; viewport ${viewport.url}; stop with \`npm run stop\``);
  // The bot socket and the control endpoint keep the loop alive; we return only once a stop
  // (signal, `npm run stop`, or the tray) has run every hook.
  await shutdown.whenComplete();
  process.exit(0);
}

main().catch((error: unknown) => {
  log(`fatal: ${(error as Error).stack ?? String(error)}`);
  process.exit(1);
});
