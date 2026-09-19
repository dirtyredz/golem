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
import type { DecisionPayload, DecisionTrigger, OutcomeLog } from "../memory/outcome-log.js";
import { executeSkill } from "../skills/executor.js";
import { readSkillSource, writeSkill } from "../skills/loader.js";
import { runWithRepair, type Repair } from "../skills/retry.js";
import type { SignatureIndex } from "../skills/signature.js";
import { createHourlyBudget } from "./budget.js";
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
  /**
   * The learning ratchet's decision seam (P3): called once per planner decision so the no-progress
   * detector can watch for thrash (a goal repeated without moving on).
   */
  readonly onDecision?: (decision: DecisionPayload) => void;
  /**
   * The learning ratchet's authoring seam (P3): called when the loop (re)authors a skill, with the
   * source it replaced (null for a brand-new skill), so the ratchet can version it.
   */
  readonly onSkillAuthored?: (id: string, previousSource: string | null, newSource: string) => void;
  /**
   * Per-hour planner spend cap in USD (P4 cost hardening). When the trailing-hour cost reaches it, the
   * loop halts planner calls — George runs reflex-only — until the window rolls. 0 (the default)
   * disables the cap; the owner sets a real value after the caching fix lets a run measure per-call
   * cost. See `budget.ts`.
   */
  readonly hourlyBudgetUsd?: number;
  /** Injectable clock for the budget window (tests); defaults to `Date.now`. */
  readonly now?: () => number;
}

export interface AgentLoop {
  stop(): void;
  /** Force the planner to reconsider its approach on the next cycle (the ratchet's `rethink`). */
  rethink(): void;
}

type Outcome = "done" | "failed" | "cancelled";

/** Trigger priority when several are pending; the stronger one wins. */
const TRIGGER_RANK: Record<DecisionTrigger, number> = {
  rethink: 5,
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
  const now = options.now ?? Date.now;
  const budget = createHourlyBudget(options.hourlyBudgetUsd ?? 0, undefined, now);
  let budgetTripped = false;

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
    budget.record(payload.costUsd);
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
    // author_skill: write, then run under the Voyager repair loop. Capture the source we're about to
    // overwrite first, so the ratchet can version this authoring against its last-good (P3).
    const previousSource = await readSkillSource(skillsDir, action.skillId).catch(() => null);
    let module;
    try {
      module = await writeSkill(skillsDir, action.skillId, action.code, index);
    } catch (error) {
      noteFailure(`authored code rejected: ${(error as Error).message}`);
      return "failed";
    }
    options.onSkillAuthored?.(action.skillId, previousSource, action.code);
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
    // Cost hard-stop: if the trailing-hour planner spend has hit the cap, do not spend on a decision.
    // Leave the trigger pending and re-arm once the window frees; the reflex layer keeps George alive.
    if (budget.overBudget()) {
      const wait = Math.min(budget.msUntilUnder(), 60_000);
      if (!budgetTripped) {
        budgetTripped = true;
        log(
          `hourly planner budget $${budget.limitUsd.toFixed(2)} reached ` +
            `($${budget.spentLastHour().toFixed(4)} spent in last hour) — planner halted, ` +
            `reflex-only until the window rolls (~${Math.ceil(wait / 1000)}s)`,
        );
      }
      if (timer === null && !stopped) {
        timer = setTimeout(
          () => {
            timer = null;
            void cycle();
          },
          Math.max(wait, minIntervalMs),
        );
      }
      return;
    }
    budgetTripped = false;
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
      budget.record(decision.payload.costUsd);
      options.onDecision?.(decision.payload);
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
        // The learning ratchet owns the `died`/`respawned` log records (it runs even without a
        // planner); the loop only reacts by starting a fresh decision cycle.
        request("goal_failed");
        break;
      case "died":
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
    rethink() {
      // Drop the current goal and force a reconsidering decision; abort any running skill so the
      // failing approach is not left in flight (the ratchet raises this on a spiral or a rut).
      currentGoal = null;
      running?.abort();
      request("rethink");
    },
    stop() {
      stopped = true;
      unsubscribe();
      clearInterval(heartbeat);
      if (timer !== null) clearTimeout(timer);
      running?.abort();
    },
  };
}
