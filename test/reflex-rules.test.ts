import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type {
  AdapterEvent,
  DamageSource,
  EntityObservation,
  Snapshot,
} from "../src/adapter/index.js";
import { TagStore } from "../src/memory/tags.js";
import { damageInWindow, fleePoint } from "../src/reflex/flee-point.js";
import { DEFAULT_REFLEX_PARAMS } from "../src/reflex/params.js";
import { PRIORITY, type RuleContext } from "../src/reflex/rule.js";
import { AvoidRadius } from "../src/reflex/rules/avoid-radius.js";
import { EngageRetreat } from "../src/reflex/rules/engage-retreat.js";
import { FleeLowVital } from "../src/reflex/rules/flee-low-vital.js";
import { FleeUnderDamage } from "../src/reflex/rules/flee-under-damage.js";

const THREAT = "entity_7" as const;
const SHEEPISH = "entity_3" as const;

function entity(
  handle: `e${number}`,
  type: typeof THREAT | typeof SHEEPISH,
  rel: [number, number, number],
): EntityObservation {
  return {
    handle,
    type,
    position: { x: rel[0], y: 64 + rel[1], z: rel[2] },
    relative: { x: rel[0], y: rel[1], z: rel[2] },
    velocity: { x: 0, y: 0, z: 0 },
    attrs: [],
  };
}

function snapshot(entities: EntityObservation[]): Snapshot {
  return {
    tick: 100,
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
    entities,
    blocks: [],
    inventory: { capacity: 36, slots: [], activeSlot: 27 },
    hud: { effects: [], container: null, combine: null },
    teaching: [],
    bounds: {
      volume: { halfX: 16, halfY: 8, halfZ: 16 },
      maxEntities: 32,
      maxBlocks: 0,
      entitiesTruncated: false,
      blocksTruncated: false,
    },
  };
}

function ctx(overrides: Partial<RuleContext> = {}): RuleContext {
  const tags = new TagStore();
  tags.tag(THREAT, "threat", 1);
  return {
    params: DEFAULT_REFLEX_PARAMS,
    tags,
    lastScan: snapshot([]),
    mortality: null,
    now: 10_000,
    ...overrides,
  };
}

const hit = (delta: number, source: DamageSource = { kind: "unattributed" }): AdapterEvent => ({
  kind: "damaged",
  tick: 100,
  stat: "stat_4",
  delta: -delta,
  cause: null,
  source,
});

describe("flee geometry", () => {
  it("runs directly away from the threat centroid at the requested distance", () => {
    const p = fleePoint({ x: 0, y: 64, z: 0 }, [{ x: 3, y: 64, z: 0 }], 10);
    assert.deepEqual(p, { x: -10, y: 64, z: 0 });
  });
  it("runs backwards relative to the facing when nothing is attributed", () => {
    const p = fleePoint({ x: 0, y: 64, z: 0 }, [], 5, { yaw: 0, pitch: 0 });
    // yaw 0 faces -z; backwards is +z.
    assert.ok(Math.abs(p.z - 5) < 1e-9 && Math.abs(p.x) < 1e-9);
  });
  it("window sums only recent damage and prunes the rest", () => {
    const entries = [
      { at: 0, amount: 4 },
      { at: 9_000, amount: 2 },
      { at: 9_500, amount: 3 },
    ];
    assert.equal(damageInWindow(entries, 10_000, 3_000), 5);
    assert.equal(entries.length, 2);
  });
});

describe("rule: flee-under-damage", () => {
  it("ignores a light hit, flees once the window's damage crosses the threshold", () => {
    const rule = new FleeUnderDamage();
    const c = ctx();
    assert.equal(rule.onEvent(hit(2), c), null);
    assert.equal(rule.onEvent(hit(2), { ...c, now: c.now + 500 }), null);
    const intent = rule.onEvent(hit(2), { ...c, now: c.now + 1_000 });
    assert.ok(intent);
    assert.equal(intent.priority, PRIORITY.flee);
    assert.equal(intent.request.kind, "navigate");
    // The burst is spent: the next light hit does not flee again.
    assert.equal(rule.onEvent(hit(2), { ...c, now: c.now + 1_100 }), null);
  });

  it("flees on a single heavy hit, away from the attributed entity", () => {
    const rule = new FleeUnderDamage();
    const c = ctx({ lastScan: snapshot([entity("e1", THREAT, [4, 0, 0])]) });
    const intent = rule.onEvent(hit(9, { kind: "entity", handle: "e1", type: THREAT }), c);
    assert.ok(intent && intent.request.kind === "navigate");
    assert.ok(intent.request.target.kind === "point" && intent.request.target.pos.x < -5);
  });

  it("does nothing without a scan to say where it is, and resets on respawn", () => {
    const rule = new FleeUnderDamage();
    assert.equal(rule.onEvent(hit(20), ctx({ lastScan: null })), null);
    const c = ctx();
    rule.onEvent(hit(4), c);
    rule.onEvent({ kind: "respawned", tick: 1, position: { x: 0, y: 0, z: 0 } }, c);
    assert.equal(rule.recentDamage(c.now, 3_000), 0);
  });
});

describe("rule: flee-low-vital (learned anchor)", () => {
  const low: AdapterEvent = {
    kind: "stat_changed",
    tick: 1,
    stat: { id: "stat_4", value: 5, max: 20 },
  };
  it("is inert until the mortality anchor is confident", () => {
    const rule = new FleeLowVital();
    assert.equal(rule.onEvent(low, ctx({ mortality: null })), null);
    assert.equal(
      rule.onEvent(low, ctx({ mortality: { stat: "stat_4", confidence: 0.2, deaths: 2 } })),
      null,
    );
  });
  it("flees when the learned stat drops low, once per dip, and only for that stat", () => {
    const rule = new FleeLowVital();
    const c = ctx({ mortality: { stat: "stat_4", confidence: 0.8, deaths: 5 } });
    assert.equal(rule.onEvent({ ...low, stat: { id: "stat_9", value: 1, max: 20 } }, c), null);
    assert.ok(rule.onEvent(low, c));
    assert.equal(rule.onEvent(low, c), null);
    rule.onEvent({ ...low, stat: { id: "stat_4", value: 20, max: 20 } }, c);
    assert.ok(rule.onEvent(low, c));
  });
});

describe("rule: avoid-radius", () => {
  it("steps away from tagged threats inside the radius and ignores untagged neighbours", () => {
    const rule = new AvoidRadius();
    const c = ctx();
    assert.equal(rule.onScan(snapshot([entity("e1", SHEEPISH, [2, 0, 0])]), c), null);
    assert.equal(rule.onScan(snapshot([entity("e1", THREAT, [9, 0, 0])]), c), null);
    const intent = rule.onScan(snapshot([entity("e1", THREAT, [3, 0, 0])]), c);
    assert.ok(intent && intent.request.kind === "navigate");
    assert.equal(intent.priority, PRIORITY.avoid);
    assert.ok(intent.request.target.kind === "point" && intent.request.target.pos.x < 0);
  });
});

describe("rule: engage / retreat", () => {
  it("engages a lone close threat while damage taken is under budget", () => {
    const rule = new EngageRetreat(() => 0);
    const intent = rule.onScan(snapshot([entity("e1", THREAT, [2, 0, 0])]), ctx());
    assert.ok(intent && intent.request.kind === "attack");
    assert.equal(intent.request.handle, "e1");
    assert.equal(intent.priority, PRIORITY.engage);
  });
  it("retreats instead when over the damage budget or outnumbered", () => {
    const hurt = new EngageRetreat(() => 99);
    const r1 = hurt.onScan(snapshot([entity("e1", THREAT, [2, 0, 0])]), ctx());
    assert.ok(r1 && r1.request.kind === "navigate" && r1.priority === PRIORITY.retreat);
    const fine = new EngageRetreat(() => 0);
    const r2 = fine.onScan(
      snapshot([entity("e1", THREAT, [2, 0, 0]), entity("e2", THREAT, [0, 0, 3])]),
      ctx(),
    );
    assert.ok(r2 && r2.request.kind === "navigate" && r2.priority === PRIORITY.retreat);
  });
  it("does nothing when no tagged threat is near", () => {
    const rule = new EngageRetreat(() => 0);
    assert.equal(rule.onScan(snapshot([entity("e1", SHEEPISH, [1, 0, 0])]), ctx()), null);
  });
});
