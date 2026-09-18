/**
 * Action dispatch for the P0 subset: `navigate`, `move`, `look`, `wait`, `stop`, `respawn`.
 * Everything else in the vocabulary resolves `failed / unsupported` — never throws, never
 * advertised in capabilities.
 *
 * Serialization: one body action at a time. A request arriving while one runs QUEUES behind it,
 * unless `preempt: true` (the reflex layer's right), which cancels the running action first — its
 * promise then resolves `cancelled`. `stop` is the explicit cancel and always runs immediately.
 *
 * Results are OBSERVED: the effects list is whatever the event bridge saw between start and end
 * (movement, damage, stat changes, block changes, entities leaving), never a semantic outcome.
 *
 * Rejects only when there is no link to the game (no bot object); a dead-but-connected body
 * resolves `failed / dead`.
 */

import type { Bot } from "mineflayer";
import pathfinderPlugin from "mineflayer-pathfinder";
import { Vec3 as MfVec3 } from "vec3";

import type {
  ActionOptions,
  ActionRequest,
  ActionResult,
  FailureReason,
  MoveControls,
  NavTarget,
  ObservedEffect,
} from "../adapter/actions.js";
import type { AdapterEvent } from "../adapter/events.js";
import type { ActionHandle, StatId, StatReading } from "../adapter/ids.js";
import type { EventBridge } from "./events.js";
import type { EntityHandles } from "./handles.js";
import { toVec3 } from "./perception.js";

const { goals } = pathfinderPlugin;

/** Default give-up for pathing when the caller sets no `timeoutMs`. */
const NAVIGATE_TIMEOUT_MS = 60_000;
const DEFAULT_NAV_TOLERANCE = 1;
/** Position delta below which no `moved` effect is reported. */
const MOVED_EPSILON = 0.05;

class Cancelled extends Error {
  constructor(readonly outcome: "cancelled" | "timeout") {
    super(outcome);
  }
}

class Failed extends Error {
  constructor(readonly reason: FailureReason) {
    super(reason);
  }
}

interface Running {
  readonly handle: ActionHandle;
  cancel(outcome: "cancelled" | "timeout"): void;
}

export interface ActionContext {
  /** Null when the link is down — the one case `act` rejects. */
  readonly bot: () => Bot | null;
  readonly isAlive: () => boolean;
  readonly handles: () => EntityHandles;
  /** Current vital readings, to compute per-stat deltas over the action window. */
  readonly vitals: () => readonly StatReading[];
  readonly events: EventBridge;
  /** Resolves on the next respawn (the session knows when). */
  readonly waitForRespawn: () => Promise<void>;
}

/** Event kinds that double as observed effects of a running action. `vitals` = last value seen per stat in the window. */
function effectFromEvent(event: AdapterEvent, vitals: Map<StatId, number>): ObservedEffect | null {
  switch (event.kind) {
    case "damaged":
      return { kind: "damaged", cause: event.cause };
    case "stat_changed": {
      const previous = vitals.get(event.stat.id) ?? event.stat.value;
      vitals.set(event.stat.id, event.stat.value);
      return { kind: "stat_changed", stat: event.stat.id, delta: event.stat.value - previous };
    }
    case "block_changed":
      return { kind: "block_changed", pos: event.pos, from: event.from, to: event.to };
    case "entity_left":
      return { kind: "entity_left", handle: event.handle };
    default:
      return null;
  }
}

function sleep(ms: number, signal: { cancelled: () => Cancelled | null }): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setInterval(() => {
      const c = signal.cancelled();
      if (c) {
        clearInterval(timer);
        reject(c);
      }
    }, 50);
    setTimeout(() => {
      clearInterval(timer);
      const c = signal.cancelled();
      if (c) reject(c);
      else resolve();
    }, ms);
  });
}

export class ActionDispatcher {
  private running: Running | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private nextHandle = 1;

  constructor(private readonly ctx: ActionContext) {}

  act(request: ActionRequest, options: ActionOptions = {}): Promise<ActionResult> {
    if (this.ctx.bot() === null) {
      return Promise.reject(new Error("mc: no link to the game (session lost)"));
    }
    const handle: ActionHandle = `a${this.nextHandle++}`;
    if (request.kind === "stop") {
      this.running?.cancel("cancelled");
      return Promise.resolve(this.finish(handle, request, "done", undefined, [], this.tick()));
    }
    if (options.preempt) this.running?.cancel("cancelled");
    const run = this.queue.then(() => this.run(handle, request, options));
    this.queue = run.catch(() => undefined);
    return run;
  }

  private tick(): number {
    return this.ctx.events.tick;
  }

  private async run(
    handle: ActionHandle,
    request: ActionRequest,
    options: ActionOptions,
  ): Promise<ActionResult> {
    const startedTick = this.tick();
    const bot = this.ctx.bot();
    if (bot === null) throw new Error("mc: no link to the game (session lost)");

    let cancel: Cancelled | null = null;
    const signal = { cancelled: () => cancel };
    this.running = {
      handle,
      cancel: (outcome) => {
        cancel ??= new Cancelled(outcome);
      },
    };

    const effects: ObservedEffect[] = [];
    const vitals = new Map(this.ctx.vitals().map((s) => [s.id, s.value]));
    const unsubscribe = this.ctx.events.subscribe((event) => {
      const effect = effectFromEvent(event, vitals);
      if (effect) effects.push(effect);
    });
    const startPos = toVec3(bot.entity.position);
    const timeoutMs =
      options.timeoutMs ?? (request.kind === "navigate" ? NAVIGATE_TIMEOUT_MS : undefined);
    const timer =
      timeoutMs !== undefined
        ? setTimeout(
            () => this.running?.handle === handle && this.running.cancel("timeout"),
            timeoutMs,
          )
        : null;

    let status: ActionResult["status"] = "done";
    let reason: FailureReason | undefined;
    try {
      if (request.kind !== "respawn" && !this.ctx.isAlive()) throw new Failed("dead");
      await this.perform(bot, request, signal);
    } catch (error) {
      if (error instanceof Cancelled) {
        status = error.outcome === "timeout" ? "failed" : "cancelled";
        reason = error.outcome === "timeout" ? "timeout" : undefined;
      } else if (error instanceof Failed) {
        status = "failed";
        reason = error.reason;
      } else {
        status = "failed";
        reason = "blocked";
      }
    } finally {
      if (timer) clearTimeout(timer);
      unsubscribe();
      if (this.running?.handle === handle) this.running = null;
      this.settleBody(bot);
    }

    const endPos = toVec3(bot.entity.position);
    const dx = endPos.x - startPos.x;
    const dy = endPos.y - startPos.y;
    const dz = endPos.z - startPos.z;
    if (dx * dx + dy * dy + dz * dz > MOVED_EPSILON * MOVED_EPSILON) {
      effects.unshift({ kind: "moved", from: startPos, to: endPos });
    }
    return this.finish(handle, request, status, reason, effects, startedTick);
  }

  private finish(
    handle: ActionHandle,
    request: ActionRequest,
    status: ActionResult["status"],
    reason: FailureReason | undefined,
    effects: ObservedEffect[],
    startedTick: number,
  ): ActionResult {
    const base = {
      handle,
      kind: request.kind,
      status,
      effects,
      startedTick,
      endedTick: this.tick(),
    };
    const result: ActionResult = reason === undefined ? base : { ...base, reason };
    this.ctx.events.emit({ kind: "action_result", tick: result.endedTick, result });
    return result;
  }

  /** Leave no control held or path in progress after an action ends, however it ended. */
  private settleBody(bot: Bot): void {
    try {
      bot.clearControlStates();
      if (bot.pathfinder?.isMoving()) bot.pathfinder.stop();
    } catch {
      // The bot object may already be gone; nothing to settle.
    }
  }

  private async perform(
    bot: Bot,
    request: ActionRequest,
    signal: { cancelled: () => Cancelled | null },
  ): Promise<void> {
    switch (request.kind) {
      case "navigate":
        return this.navigate(
          bot,
          request.target,
          request.tolerance ?? DEFAULT_NAV_TOLERANCE,
          signal,
        );
      case "move":
        return this.move(bot, request.controls, request.durationMs, signal);
      case "look":
        return this.look(bot, request.at);
      case "wait":
        return sleep(request.durationMs, signal);
      case "respawn":
        return this.respawn(bot);
      default:
        throw new Failed("unsupported");
    }
  }

  private resolveTarget(bot: Bot, target: NavTarget): MfVec3 {
    if (target.kind === "point") return new MfVec3(target.pos.x, target.pos.y, target.pos.z);
    const id = this.ctx.handles().gameIdFor(target.handle);
    const entity = id === undefined ? undefined : bot.entities[id];
    if (!entity || !entity.isValid) throw new Failed("no_such_target");
    return entity.position.clone();
  }

  private async navigate(
    bot: Bot,
    target: NavTarget,
    tolerance: number,
    signal: { cancelled: () => Cancelled | null },
  ): Promise<void> {
    const point = this.resolveTarget(bot, target);
    const goal = new goals.GoalNear(point.x, point.y, point.z, tolerance);
    const watchdog = setInterval(() => {
      if (signal.cancelled()) bot.pathfinder.stop();
    }, 100);
    try {
      await bot.pathfinder.goto(goal);
    } catch (error) {
      const c = signal.cancelled();
      if (c) throw c;
      const name = (error as { name?: string }).name ?? "";
      if (name === "NoPath" || name === "Timeout") throw new Failed("unreachable");
      if (name === "PathStopped" || name === "GoalChanged") throw new Failed("interrupted");
      throw new Failed("blocked");
    } finally {
      clearInterval(watchdog);
    }
    const c = signal.cancelled();
    if (c) throw c;
  }

  private async move(
    bot: Bot,
    controls: MoveControls,
    durationMs: number,
    signal: { cancelled: () => Cancelled | null },
  ): Promise<void> {
    if (controls.look) await bot.look(controls.look.yaw, controls.look.pitch, true);
    bot.setControlState("forward", controls.forward === 1);
    bot.setControlState("back", controls.forward === -1);
    bot.setControlState("right", controls.strafe === 1);
    bot.setControlState("left", controls.strafe === -1);
    bot.setControlState("jump", controls.jump === true);
    bot.setControlState("sprint", controls.sprint === true);
    bot.setControlState("sneak", controls.crouch === true);
    try {
      await sleep(durationMs, signal);
    } finally {
      bot.clearControlStates();
    }
  }

  private async look(bot: Bot, at: NavTarget): Promise<void> {
    const point = this.resolveTarget(bot, at);
    if (at.kind === "entity") point.translate(0, 1.6, 0);
    await bot.lookAt(point, true);
  }

  private async respawn(bot: Bot): Promise<void> {
    if (this.ctx.isAlive()) throw new Failed("nothing_happened");
    const respawned = this.ctx.waitForRespawn();
    bot.respawn();
    await respawned;
  }
}
