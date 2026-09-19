/**
 * golem — composition root. Wires the modules together and nothing else.
 *
 * Wiring (down the stack): env → runner (shutdown seam, control endpoint, signals) → the Minecraft
 * body (`agent` face down the stack, `groundTruth` + body hook only to watch) → memory (tags,
 * mortality, episodic outcome log; per world) → the invariant guard over the agent → the reflex layer
 * → the P3 learning ratchet (owns died/respawned, versions params/skills, reverts, guards) → the P4
 * optimizer (searches the reflex params, proposes candidates into the ratchet; no LLM) → the P2
 * planner's event-driven agent loop (only when `ANTHROPIC_API_KEY` is set; else reflex-only).
 * Everything above the body receives the GUARDED adapter.
 */

import { createMineflayerBundle } from "./mc/mineflayer-adapter.js";
import { loadMcConfig } from "./mc/config.js";
import { openMemoryStore } from "./memory/store.js";
import { openOutcomeLog } from "./memory/outcome-log.js";
import { startLearningRatchet } from "./learning/ratchet.js";
import { startOptimizer } from "./optimizer/optimizer.js";
import { createPlannerClient } from "./planner/client.js";
import { startAgentLoop, type AgentLoop } from "./planner/loop.js";
import { Planner } from "./planner/planner.js";
import { guardAdapter } from "./reflex/invariants/guard.js";
import { ReflexParamStore } from "./reflex/params.js";
import { startReflexLayer } from "./reflex/reflex-layer.js";
import { loadRunnerConfig, startControlEndpoint } from "./runner/control.js";
import { ShutdownRegistry } from "./runner/shutdown.js";
import { installSignalHandlers } from "./runner/signals.js";
import { loadSkills, writeSkill } from "./skills/loader.js";
import { startViewport } from "./watch/viewport.js";

const FLUSH_INTERVAL_MS = 30_000;
/** Authored skills are version-controlled here (one file per skill), distinct from data/runtime. */
const SKILLS_DIR = "data/skills";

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

  const config = loadMcConfig();
  const bundle = await createMineflayerBundle({ config, log: tagged("[mc]") });
  // LIFO: the flush registered last runs first, before the link is released.
  shutdown.register("adapter close", () => bundle.agent.close());
  shutdown.register("label table flush", () => bundle.labels.persist());

  // Memory is per world, like the label table: the world id is a hash, never a name.
  const memory = await openMemoryStore({
    dataDir: config.dataDir,
    worldId: bundle.labels.worldId,
    stats: bundle.agent.capabilities.stats,
  });
  shutdown.register("memory flush", () => memory.persist());
  // The episodic outcome log: append-only per world, the dashboard's contract (P2).
  const outcomeLog = await openOutcomeLog({
    dataDir: config.dataDir,
    worldId: bundle.labels.worldId,
  });
  shutdown.register("outcome log flush", () => outcomeLog.flush());
  const flushTimer = setInterval(() => {
    void bundle.labels
      .persist()
      .catch((error: unknown) => log(`label flush failed: ${(error as Error).message}`));
    void memory
      .persist()
      .catch((error: unknown) => log(`memory flush failed: ${(error as Error).message}`));
    void outcomeLog
      .flush()
      .catch((error: unknown) => log(`outcome log flush failed: ${(error as Error).message}`));
  }, FLUSH_INTERVAL_MS);
  shutdown.register("flush timer", () => clearInterval(flushTimer));

  const viewport = startViewport({
    body: bundle.body,
    groundTruth: bundle.groundTruth,
    port: Number(process.env["VIEWER_PORT"] ?? 3007),
    // Default third-person (George's body in view). Set VIEWER_FIRST_PERSON=1 for the only stock
    // mode whose camera stays on George and follows him — see ViewportOptions.firstPerson.
    firstPerson: process.env["VIEWER_FIRST_PERSON"] === "1",
    log: tagged("[watch]"),
  });
  shutdown.register("viewport", () => viewport.close());

  // Nothing above the body gets the raw adapter: the invariants sit directly on top of it.
  const agent = guardAdapter(bundle.agent, memory.tags);
  const params = new ReflexParamStore();
  const reflex = startReflexLayer({
    agent,
    params,
    tags: memory.tags,
    mortality: memory.mortality,
    log: tagged("[reflex]"),
  });
  shutdown.register("reflex layer", () => reflex.stop());

  // The learning ratchet (P3). Lives outside the avatar and survives death: it owns the `died` /
  // `respawned` log records, versions the reflex params and authored skills (last-good vs.
  // candidate), reverts a regressing candidate, and fires the death-spiral / no-progress guards that
  // raise `rethink` at the planner. It runs even without a planner (the spiral guard protects a
  // reflex-only overnight run too). `restoreSkill` and `rethink` are late-bound to the planner loop
  // below, which may not exist.
  let loop: AgentLoop | undefined;
  let restoreAuthoredSkill: ((id: string, source: string) => Promise<void>) | null = null;
  const ratchet = await startLearningRatchet({
    params,
    outcomeLog,
    dataDir: config.dataDir,
    worldId: bundle.labels.worldId,
    agent,
    onRethink: () => loop?.rethink(),
    restoreSkill: (id, source) => restoreAuthoredSkill?.(id, source),
    log: tagged("[learning]"),
  });
  shutdown.register("learning ratchet flush", () => ratchet.persist());

  // The optimizer (P4). No LLM: it reads the outcome log, scores each param-set epoch with the full
  // progress-per-effort fitness, and PROPOSES the next candidate into the ratchet's candidate slot —
  // the ratchet still owns trial/accept/revert. Runs reflex-only too (candidates are trialed against
  // deaths). Driven by a slow timer, never per tick; it only proposes when no candidate is pending.
  const optimizer = await startOptimizer({
    outcomeLog,
    ratchet,
    baseParams: params.current,
    dataDir: config.dataDir,
    worldId: bundle.labels.worldId,
    log: tagged("[optimizer]"),
  });
  const optimizerStepMs = Number(process.env["OPTIMIZER_STEP_MS"] ?? 60_000);
  const optimizerTimer = setInterval(() => {
    void optimizer
      .step()
      .catch((error: unknown) => log(`optimizer step failed: ${(error as Error).message}`));
  }, optimizerStepMs);
  optimizerTimer.unref();
  shutdown.register("optimizer timer", () => clearInterval(optimizerTimer));
  shutdown.register("optimizer flush", () => optimizer.persist());

  // The planner brain (P2). It authors and selects skills, event-driven, over a bounded context.
  // Without a key George still lives on reflexes; the planner simply does not run.
  const apiKey = process.env["ANTHROPIC_API_KEY"];
  if (apiKey) {
    const index = await loadSkills(SKILLS_DIR, tagged("[skills]"));
    tagged("[skills]")(`loaded ${index.count()} skill(s) from ${SKILLS_DIR}`);
    const workspaceId = process.env["ANTHROPIC_WORKSPACE_ID"];
    const planner = new Planner({
      client: createPlannerClient(apiKey, workspaceId ? { workspaceId } : {}),
      model: process.env["PLANNER_MODEL"] ?? "claude-haiku-4-5",
      hardModel: process.env["PLANNER_HARD_MODEL"] ?? "claude-sonnet-5",
      log: tagged("[planner]"),
    });
    // Reverting a skill means writing its last-good source back through the same loader path.
    restoreAuthoredSkill = async (id, source) => {
      await writeSkill(SKILLS_DIR, id, source, index);
    };
    loop = startAgentLoop({
      agent,
      planner,
      index,
      skillsDir: SKILLS_DIR,
      lessons: memory.lessons,
      outcomeLog,
      log: tagged("[planner]"),
      // Per-hour spend hard-stop (P4). 0 = disabled (the shipped default); the owner sets a real cap
      // after the prompt-caching fix lets a billed run measure per-call cost. See planner/budget.ts.
      hourlyBudgetUsd: Number(process.env["PLANNER_HOURLY_BUDGET_USD"] ?? 0),
      onDecision: (decision) => ratchet.noteDecision(decision),
      onSkillAuthored: (id, previousSource, newSource) =>
        void ratchet.noteSkillAuthored(id, previousSource, newSource),
    });
    shutdown.register("agent loop", () => loop!.stop());
  } else {
    log("ANTHROPIC_API_KEY unset — planner disabled; George runs on reflexes only");
  }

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
