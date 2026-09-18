import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type {
  ActionOptions,
  ActionRequest,
  ActionResult,
  AdapterEvent,
  EventListener,
  GameAdapter,
  NavigationCosts,
  Snapshot,
} from "../src/adapter/index.js";
import { MortalityLearner } from "../src/memory/mortality.js";
import { TagStore } from "../src/memory/tags.js";
import { guardAdapter } from "../src/reflex/invariants/guard.js";
import { ReflexParamStore } from "../src/reflex/params.js";
import { startReflexLayer } from "../src/reflex/reflex-layer.js";

const LAVA = "block_142" as const;
const ZOMBIE = "entity_7" as const;

/** A body that records what it is asked and lets the test push events. */
class FakeAdapter implements GameAdapter {
  readonly capabilities = {
    contractVersion: 1 as const,
    sessionId: "00000000-0000-4000-8000-000000000000",
    actions: ["navigate", "attack", "break"] as const,
    events: [] as const,
    observation: {
      defaultVolume: { halfX: 1, halfY: 1, halfZ: 1 },
      maxVolume: { halfX: 1, halfY: 1, halfZ: 1 },
      maxEntities: 1,
      maxBlocks: 1,
      light: false,
      dayPhase: false,
      inspect: true,
    },
    stats: [{ id: "stat_4" as const, min: 0, max: 20 }],
    equipSlots: [],
    inventoryCapacity: 36,
    teaching: { structured: false, text: false },
    respawn: true,
    tickRate: 20,
  };
  readonly acted: { request: ActionRequest; options: ActionOptions | undefined }[] = [];
  readonly costs: NavigationCosts[] = [];
  private readonly listeners = new Set<EventListener>();
  private handle = 0;
  alive = true;
  entities: Snapshot["entities"] = [];

  push(event: AdapterEvent): void {
    for (const l of this.listeners) l(event);
  }
  observe(): Promise<Snapshot> {
    return Promise.resolve({
      tick: 1,
      capturedAt: 0,
      self: {
        position: { x: 0, y: 64, z: 0 },
        orientation: { yaw: 0, pitch: 0 },
        velocity: { x: 0, y: 0, z: 0 },
        stats: [],
        attrs: [],
        held: null,
        equipment: [],
      },
      entities: this.entities,
      blocks: [],
      inventory: { capacity: 36, slots: [], activeSlot: 27 },
      hud: { effects: [], container: null, combine: null },
      teaching: [],
      bounds: {
        volume: { halfX: 1, halfY: 1, halfZ: 1 },
        maxEntities: 1,
        maxBlocks: 0,
        entitiesTruncated: false,
        blocksTruncated: false,
      },
    });
  }
  inspect(): Promise<never> {
    return Promise.reject(new Error("not needed"));
  }
  act(request: ActionRequest, options?: ActionOptions): Promise<ActionResult> {
    this.acted.push({ request, options });
    this.handle += 1;
    return Promise.resolve({
      handle: `a${this.handle}`,
      kind: request.kind,
      status: "done",
      effects: [],
      startedTick: 1,
      endedTick: 2,
    });
  }
  subscribe(listener: EventListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  setNavigationCosts(costs: NavigationCosts): void {
    this.costs.push(costs);
  }
  isAlive(): boolean {
    return this.alive;
  }
  close(): Promise<void> {
    return Promise.resolve();
  }
}

function tick(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

describe("reflex layer", () => {
  it("flees with preempt on a heavy damaged event, and pushes a hazard tag into the cost table", async () => {
    const body = new FakeAdapter();
    const tags = new TagStore();
    const mortality = new MortalityLearner(body.capabilities.stats);
    const params = new ReflexParamStore();
    let now = 1_000;
    const scans: (() => void)[] = [];
    const layer = startReflexLayer({
      agent: body,
      params,
      tags,
      mortality,
      log: () => undefined,
      now: () => now,
      setInterval: ((fn: () => void) => {
        scans.push(fn);
        return 0 as unknown as NodeJS.Timeout;
      }) as unknown as typeof setInterval,
      clearInterval: (() => undefined) as unknown as typeof clearInterval,
    });
    try {
      assert.equal(body.costs.length, 1, "costs pushed at start");
      assert.deepEqual(body.costs[0], { impassable: [], penalties: [] });

      // One scan so the layer knows where the body is.
      scans[0]!();
      await tick();

      body.push({
        kind: "damaged",
        tick: 5,
        stat: "stat_4",
        delta: -9,
        cause: null,
        source: { kind: "block", pos: { x: 2, y: 64, z: 0 }, type: LAVA },
      });
      await tick();
      assert.equal(tags.has(LAVA, "harmful-contact"), true, "learned from the event");
      assert.equal(body.costs.length, 2, "tag change re-pushed the table");
      assert.deepEqual(body.costs[1]!.penalties, [
        { type: LAVA, cost: params.current.hazardPenalty },
      ]);
      const flee = body.acted.find((a) => a.request.kind === "navigate");
      assert.ok(flee, "fled");
      assert.equal(flee.options?.preempt, true);
      assert.equal(layer.active, null, "the fake body finished the action immediately");

      body.push({
        kind: "died",
        tick: 6,
        position: { x: 2, y: 64, z: 0 },
        cause: null,
        source: { kind: "block", pos: { x: 2, y: 64, z: 0 }, type: LAVA },
        statsAtDeath: [{ id: "stat_4", value: 0, max: 20 }],
      });
      await tick();
      assert.deepEqual(body.costs.at(-1)!.impassable, [LAVA], "death made it impassable");
      assert.equal(mortality.toRecord().deaths, 1);

      // A lone tagged threat inside the engage distance on the next scan, with the damage window
      // long expired → engage outranks avoid, so the body is told to attack.
      tags.tag(ZOMBIE, "threat", 7);
      body.entities = [
        {
          handle: "e1",
          type: ZOMBIE,
          position: { x: 2, y: 64, z: 0 },
          relative: { x: 2, y: 0, z: 0 },
          velocity: { x: 0, y: 0, z: 0 },
          attrs: [],
        },
      ];
      now += 10_000;
      scans[0]!();
      await tick();
      await tick();
      const last = body.acted.at(-1)!;
      assert.equal(last.request.kind, "attack");
      assert.equal(last.options?.preempt, true);
    } finally {
      layer.stop();
    }
  });

  it("guard refuses a break underfoot without touching the body", async () => {
    const body = new FakeAdapter();
    const tags = new TagStore();
    const agent = guardAdapter(body, tags);
    const result = await agent.act({ kind: "break", pos: { x: 0, y: 63, z: 0 } });
    assert.equal(result.status, "failed");
    assert.equal(result.reason, "blocked");
    assert.equal(body.acted.length, 0);
    assert.ok(Object.isFrozen(agent));
  });
});
