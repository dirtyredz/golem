/**
 * The reflex layer — sits between the adapter's event stream and its actions (ARCHITECTURE §2,
 * layer 3). Three jobs, all LLM-free and millisecond-cheap:
 *
 * 1. LEARN from events: hand every event to memory (`hazard-learning`, `mortality`) so tags and
 *    the fatal-stat anchor accrue from experience.
 * 2. PUSH the invariants down: whenever a hazard tag or the params change, rebuild the
 *    `NavigationCosts` (lethal-contact invariant) and hand it to the body.
 * 3. ARBITRATE the rules: every event and every scan tick is offered to each rule; the
 *    highest-priority intent wins and is dispatched with `preempt: true`. A running intent keeps
 *    the body for its hold unless a strictly higher one arrives.
 *
 * The listener never awaits: dispatch is fire-and-forget with the result logged, so the event
 * stream is never blocked (GOTCHAS "listeners must be fast").
 */

import type { AdapterEvent, GameAdapter, Snapshot } from "../adapter/index.js";
import { learnFromEvent } from "../memory/hazard-learning.js";
import type { MortalityAnchor, MortalityLearner } from "../memory/mortality.js";
import type { TagStore } from "../memory/tags.js";
import { navigationCostsFrom } from "./invariants/lethal-contact.js";
import type { ReflexParamStore } from "./params.js";
import type { ReflexIntent, ReflexRule, RuleContext } from "./rule.js";
import { AvoidRadius } from "./rules/avoid-radius.js";
import { EngageRetreat } from "./rules/engage-retreat.js";
import { FleeLowVital } from "./rules/flee-low-vital.js";
import { FleeUnderDamage } from "./rules/flee-under-damage.js";

export interface ReflexLayerOptions {
  readonly agent: GameAdapter;
  readonly params: ReflexParamStore;
  readonly tags: TagStore;
  readonly mortality: MortalityLearner;
  readonly log: (line: string) => void;
  /** Injected for tests. */
  readonly now?: () => number;
  readonly setInterval?: typeof setInterval;
  readonly clearInterval?: typeof clearInterval;
}

export interface ReflexLayer {
  stop(): void;
  /** The intent currently holding the body, if any. */
  readonly active: ReflexIntent | null;
}

interface Active {
  readonly intent: ReflexIntent;
  readonly until: number;
}

export function startReflexLayer(options: ReflexLayerOptions): ReflexLayer {
  const { agent, params, tags, mortality, log } = options;
  const now = options.now ?? Date.now;
  const schedule = options.setInterval ?? setInterval;
  const unschedule = options.clearInterval ?? clearInterval;

  const flee = new FleeUnderDamage();
  const rules: readonly ReflexRule[] = [
    flee,
    new FleeLowVital(),
    new AvoidRadius(),
    new EngageRetreat((at, window) => flee.recentDamage(at, window)),
  ];

  let lastScan: Snapshot | null = null;
  let anchor: MortalityAnchor | null = mortality.anchor();
  let active: Active | null = null;
  let scanning = false;

  const context = (): RuleContext => ({
    params: params.current,
    tags,
    lastScan,
    mortality: anchor,
    now: now(),
  });

  const pushCosts = (): void => {
    const costs = navigationCostsFrom(tags, params.current.hazardPenalty);
    agent.setNavigationCosts(costs);
    log(
      `navigation costs pushed: ${costs.impassable.length} impassable, ${costs.penalties.length} penalised`,
    );
  };

  const dispatch = (intent: ReflexIntent): void => {
    const at = now();
    if (active && at < active.until && intent.priority <= active.intent.priority) return;
    active = { intent, until: at + intent.holdMs };
    log(`${intent.rule} → ${intent.request.kind} (priority ${intent.priority})`);
    const options: { preempt: true; timeoutMs?: number } = { preempt: true };
    if (intent.timeoutMs !== undefined) options.timeoutMs = intent.timeoutMs;
    void agent
      .act(intent.request, options)
      .then((result) => {
        const moved = result.effects.find((e) => e.kind === "moved");
        const distance = moved
          ? Math.hypot(moved.to.x - moved.from.x, moved.to.z - moved.from.z).toFixed(1)
          : "0";
        log(
          `${intent.rule} ${result.status}${result.reason ? ` (${result.reason})` : ""}, moved ${distance}, ${result.effects.length} effects`,
        );
        if (active?.intent === intent) active = null;
      })
      .catch((error: unknown) => {
        log(`${intent.rule} rejected: ${(error as Error).message}`);
        if (active?.intent === intent) active = null;
      });
  };

  const consider = (intents: (ReflexIntent | null)[]): void => {
    let best: ReflexIntent | null = null;
    for (const intent of intents) {
      if (intent && (best === null || intent.priority > best.priority)) best = intent;
    }
    if (best) dispatch(best);
  };

  const unsubscribe = agent.subscribe((event: AdapterEvent) => {
    const learned = learnFromEvent(event, tags);
    if (learned.length > 0) log(`learned ${learned.join(", ")}`);
    if (event.kind === "died") {
      mortality.recordDeath(event.statsAtDeath);
      anchor = mortality.anchor();
      if (anchor) {
        log(
          `mortality anchor: ${anchor.stat} (confidence ${anchor.confidence.toFixed(2)}, ${anchor.deaths} deaths)`,
        );
      }
      active = null;
    }
    if (event.kind === "session" && event.state === "connected") pushCosts();
    const ctx = context();
    consider(rules.map((rule) => rule.onEvent?.(event, ctx) ?? null));
  });

  const stopTagWatch = tags.onChange((record, added) => {
    if (added && (record.tag === "lethal-contact" || record.tag === "harmful-contact")) pushCosts();
  });
  const stopParamWatch = params.onChange(() => pushCosts());

  let timer = schedule(() => void scan(), params.current.scanIntervalMs);
  const rescheduleOnParamChange = params.onChange((p) => {
    unschedule(timer);
    timer = schedule(() => void scan(), p.scanIntervalMs);
  });

  const scan = async (): Promise<void> => {
    if (scanning || !agent.isAlive()) return;
    scanning = true;
    try {
      lastScan = await agent.observe({ includeBlocks: false, includeTeaching: false });
      const ctx = context();
      consider(rules.map((rule) => rule.onScan?.(lastScan!, ctx) ?? null));
    } catch (error) {
      log(`scan failed: ${(error as Error).message}`);
    } finally {
      scanning = false;
    }
  };

  pushCosts();

  return {
    get active() {
      return active?.intent ?? null;
    },
    stop() {
      unsubscribe();
      stopTagWatch();
      stopParamWatch();
      rescheduleOnParamChange();
      unschedule(timer);
    },
  };
}
