/**
 * The agent control loop — the event-driven chain that replaces the P0 walk (docs/ROADMAP.md P2).
 * It ties the planner to the skill library and the outcome log, over the guarded adapter, while the
 * reflex layer (P1) runs beneath it for millisecond survival and preempts the body on damage or a
 * threat.
 *
 * It is NOT a tick loop (docs/GOTCHAS.md "Cost bombs"). One decision cycle runs at a time: observe →
 * planner.decide() → run the chosen skill (with the Voyager repair loop for authored skills) → log
 * the records → chain the next cycle from the outcome, no faster than `minDecisionIntervalMs`.
 * Triggers are events (connect, respawn, a novel id) and a slow periodic reflection tick — never a
 * game tick. Death aborts the running skill; respawn starts a fresh cycle.
 */

import type { AdapterEvent, GameAdapter } from "../adapter/index.js";
import type { LessonReader } from "../memory/lessons.js";
import type { DecisionTrigger, OutcomeLog } from "../memory/outcome-log.js";
import { executeSkill } from "../skills/executor.js";
import { writeSkill } from "../skills/loader.js";
import { runWithRepair, type Repair } from "../skills/retry.js";
import type { SignatureIndex } from "../skills/signature.js";
import type { Planner, PlannerAction } from "./planner.js";
import { isHardMoment, NoveltyTracker, PERIODIC_REFLECTION_MS } from "./triggers.js";

export interface AgentLoopOptions {
  readonly agent: GameAdapter;
  readonly planner: Planner;
  readonly index: SignatureIndex;
  readonly skillsDir: string;
  readonly lessons: LessonReader;
  readonly outcomeLog: OutcomeLog;
  readonly log: (line: string) => void;
  readonly maxRetries?: number;
  readonly skillTimeoutMs?: number;
  /** Floor between decisions, so the chain paces itself instead of hammering the model. */
  readonly minDecisionIntervalMs?: number;
}

export interface AgentLoop {
  stop(): void;
}

type Outcome = "done" | "failed" | "cancelled";

/** Trigger priority when several are pending; the stronger one wins. */
const TRIGGER_RANK: Record<DecisionTrigger, number> = {
  bootstrap: 4,
  goal_reached: 3,
  goal_failed: 3,
  novel: 2,
  periodic: 1,
};

export function startAgentLoop(options: AgentLoopOptions): AgentLoop {
  const { agent, planner, index, outcomeLog, lessons, log } = options;
  const skillsDir = options.skillsDir;
  const maxRetries = options.maxRetries ?? 2;
  const timeoutMs = options.skillTimeoutMs ?? 60_000;
  const minIntervalMs = options.minDecisionIntervalMs ?? 8_000;

  const novelty = new NoveltyTracker();
  const recentFailures: string[] = [];
  let currentGoal: string | null = null;
  let consecutiveFailures = 0;
  let everDecided = false;
  let lastTick = 0;

  let busy = false;
  let stopped = false;
  let pending: DecisionTrigger | null = null;
  let timer: NodeJS.Timeout | null = null;
  let running: AbortController | null = null;

  function noteFailure(note: string): void {
    recentFailures.push(note);
    if (recentFailures.length > 20) recentFailures.shift();
    consecutiveFailures += 1;
  }

  function request(trigger: DecisionTrigger): void {
    if (stopped) return;
    pending = pending === null || TRIGGER_RANK[trigger] > TRIGGER_RANK[pending] ? trigger : pending;
    arm();
  }

  function arm(): void {
    if (busy || stopped || timer !== null || pending === null || !agent.isAlive()) return;
    timer = setTimeout(() => {
      timer = null;
      void cycle();
    }, minIntervalMs);
  }

  const repair: Repair = async (req) => {
    const { code, payload } = await planner.repairSkill({
      skillId: req.skillId,
      signatures: index.signatures(),
      goal: currentGoal,
      previousCode: req.previousCode,
      failureReason: req.outcome.reason ?? "failed",
      snapshot: req.snapshot,
      hard: isHardMoment(consecutiveFailures),
    });
    outcomeLog.append("decision", payload, req.snapshot?.tick ?? lastTick);
    log(
      `repair ${req.skillId}: ${code ? "authored" : "gave up"} ` +
        `(${payload.tokens.input}+${payload.tokens.output} tok, $${payload.costUsd.toFixed(5)})`,
    );
    return code;
  };

  async function runAction(action: PlannerAction, tick: number): Promise<Outcome> {
    const signal = running?.signal;
    if (action.kind === "none") {
      noteFailure("planner returned no action");
      return "failed";
    }
    if (action.kind === "use_skill") {
      const module = index.get(action.skillId);
      if (!module) {
        noteFailure(`unknown skill ${action.skillId}`);
        return "failed";
      }
      const res = await executeSkill(module, {
        world: agent,
        args: action.args,
        timeoutMs,
        log,
        ...(signal ? { signal } : {}),
      });
      outcomeLog.append(
        "skill_run",
        {
          skillId: action.skillId,
          args: action.args,
          outcome: res.outcome,
          ...(res.reason !== undefined ? { reason: res.reason } : {}),
          retries: 0,
          durationMs: res.durationMs,
        },
        tick,
      );
      if (res.outcome !== "done") noteFailure(`${action.skillId}: ${res.reason ?? res.outcome}`);
      return res.outcome;
    }
    // author_skill: write, then run under the Voyager repair loop.
    let module;
    try {
      module = await writeSkill(skillsDir, action.skillId, action.code, index);
    } catch (error) {
      noteFailure(`authored code rejected: ${(error as Error).message}`);
      return "failed";
    }
    const result = await runWithRepair({
      dir: skillsDir,
      index,
      world: agent,
      module,
      args: action.args,
      timeoutMs,
      maxRetries,
      repair,
      log,
      ...(signal ? { signal } : {}),
      onRun: (o, retries) =>
        outcomeLog.append(
          "skill_run",
          {
            skillId: action.skillId,
            args: action.args,
            outcome: o.outcome,
            ...(o.reason !== undefined ? { reason: o.reason } : {}),
            retries,
            durationMs: o.durationMs,
          },
          tick,
        ),
    });
    if (result.outcome.outcome !== "done") {
      noteFailure(`${action.skillId}: ${result.outcome.reason ?? result.outcome.outcome}`);
    }
    return result.outcome.outcome;
  }

  async function cycle(): Promise<void> {
    if (busy || stopped || pending === null || !agent.isAlive()) return;
    const trigger = pending;
    pending = null;
    busy = true;
    running = new AbortController();
    let outcome: Outcome = "failed";
    try {
      const snapshot = await agent.observe();
      lastTick = snapshot.tick;
      novelty.firstSeen(snapshot);
      const hard = isHardMoment(consecutiveFailures);
      const decision = await planner.decide({
        trigger,
        hard,
        snapshot,
        goal: currentGoal,
        recentFailures,
        lessons: lessons.all(),
        signatures: index.signatures(),
      });
      everDecided = true;
      outcomeLog.append("decision", decision.payload, snapshot.tick);
      currentGoal = decision.payload.goal;
      const t = decision.payload.tokens;
      log(
        `decision [${trigger}${hard ? "/hard" : ""}] ${decision.payload.model}: ` +
          `goal="${decision.payload.goal}" → ${decision.action.kind}` +
          `${decision.action.kind !== "none" ? ` ${decision.action.skillId}` : ""} ` +
          `(${t.input}+${t.output} tok, ${t.cached} cached, $${decision.payload.costUsd.toFixed(5)})`,
      );
      outcome = await runAction(decision.action, snapshot.tick);
    } catch (error) {
      log(`cycle aborted: ${(error as Error).message}`);
      noteFailure(`cycle error: ${(error as Error).message}`);
    } finally {
      if (outcome === "done") consecutiveFailures = 0;
      busy = false;
      running = null;
      if (!stopped && agent.isAlive()) request(outcome === "done" ? "goal_reached" : "goal_failed");
    }
  }

  const unsubscribe = agent.subscribe((event: AdapterEvent) => {
    switch (event.kind) {
      case "session":
        if (event.state === "connected") request(everDecided ? "goal_failed" : "bootstrap");
        break;
      case "respawned":
        outcomeLog.append("respawned", { position: event.position }, event.tick);
        request("goal_failed");
        break;
      case "died":
        outcomeLog.append(
          "died",
          {
            position: event.position,
            cause: event.cause,
            source: event.source,
            statsAtDeath: event.statsAtDeath,
          },
          event.tick,
        );
        running?.abort();
        break;
      case "entity_appeared":
        if (!busy && pending === null && !novelty.has(event.type)) request("novel");
        break;
      default:
        break;
    }
  });

  const heartbeat = setInterval(() => request("periodic"), PERIODIC_REFLECTION_MS);
  heartbeat.unref();

  if (agent.isAlive()) request("bootstrap");

  return {
    stop() {
      stopped = true;
      unsubscribe();
      clearInterval(heartbeat);
      if (timer !== null) clearTimeout(timer);
      running?.abort();
    },
  };
}
