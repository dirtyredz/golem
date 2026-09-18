import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";

import type { AdapterEvent, StatDeclaration } from "../src/adapter/index.js";
import { learnFromEvent } from "../src/memory/hazard-learning.js";
import { MIN_DEATHS, MortalityLearner } from "../src/memory/mortality.js";
import { openMemoryStore } from "../src/memory/store.js";
import { TagStore } from "../src/memory/tags.js";

const LAVA = "block_142" as const;
const ZOMBIE = "entity_7" as const;

describe("tag store", () => {
  it("adds, reinforces, reads back, and notifies", () => {
    const tags = new TagStore();
    const seen: [string, boolean][] = [];
    tags.onChange((r, added) => seen.push([`${r.id}:${r.tag}`, added]));
    assert.equal(tags.tag(LAVA, "harmful-contact", 5), true);
    assert.equal(tags.tag(LAVA, "harmful-contact", 9), false);
    assert.equal(tags.has(LAVA, "harmful-contact"), true);
    assert.equal(tags.has(LAVA, "lethal-contact"), false);
    assert.deepEqual(tags.evidence(LAVA, "harmful-contact"), {
      count: 2,
      firstTick: 5,
      lastTick: 9,
    });
    assert.deepEqual(tags.idsWith("harmful-contact"), [LAVA]);
    assert.deepEqual(tags.tagsOf(LAVA), ["harmful-contact"]);
    assert.deepEqual(seen, [
      [`${LAVA}:harmful-contact`, true],
      [`${LAVA}:harmful-contact`, false],
    ]);
  });
});

describe("hazard learning", () => {
  it("tags from attributed damage and death, and learns nothing from an unattributed hit", () => {
    const tags = new TagStore();
    const base = { tick: 1, stat: "stat_4" as const, delta: -3, cause: null };
    const blockHit: AdapterEvent = {
      kind: "damaged",
      ...base,
      source: { kind: "block", pos: { x: 1, y: 2, z: 3 }, type: LAVA },
    };
    const entityHit: AdapterEvent = {
      kind: "damaged",
      ...base,
      source: { kind: "entity", handle: "e1", type: ZOMBIE },
    };
    const fall: AdapterEvent = { kind: "damaged", ...base, source: { kind: "unattributed" } };
    assert.deepEqual(learnFromEvent(blockHit, tags), [`${LAVA}:harmful-contact`]);
    assert.deepEqual(learnFromEvent(entityHit, tags), [`${ZOMBIE}:threat`]);
    assert.deepEqual(learnFromEvent(fall, tags), []);
    assert.equal(tags.has(LAVA, "lethal-contact"), false);
    const death: AdapterEvent = {
      kind: "died",
      tick: 2,
      position: { x: 1, y: 2, z: 3 },
      cause: null,
      source: { kind: "block", pos: { x: 1, y: 2, z: 3 }, type: LAVA },
      statsAtDeath: [],
    };
    assert.deepEqual(learnFromEvent(death, tags), [`${LAVA}:lethal-contact`]);
    assert.equal(tags.has(LAVA, "lethal-contact"), true);
  });

  it("does not call a block lethal on a one-shot death — it must have hurt first", () => {
    const tags = new TagStore();
    const grass = "block_37488" as const;
    const death: AdapterEvent = {
      kind: "died",
      tick: 50,
      position: { x: 0, y: 0, z: 0 },
      cause: null,
      source: { kind: "block", pos: { x: 0, y: 0, z: 0 }, type: grass },
      statsAtDeath: [],
    };
    assert.deepEqual(learnFromEvent(death, tags), [`${grass}:harmful-contact`]);
    assert.equal(tags.has(grass, "lethal-contact"), false);
    // A hit at the same tick as the death is the fatal blow itself, not prior evidence.
    const same: AdapterEvent = { ...death, kind: "died", tick: 50 };
    assert.deepEqual(learnFromEvent(same, tags), [`${grass}:harmful-contact`]);
    // Hurt earlier, then killed: now it is proven.
    assert.deepEqual(learnFromEvent({ ...death, tick: 80 }, tags), [`${grass}:lethal-contact`]);
  });
});

describe("mortality learner (ADR-017)", () => {
  const declared: StatDeclaration[] = [
    { id: "stat_4", min: 0, max: 20 },
    { id: "stat_8", min: 0, max: 20 },
    { id: "stat_2", min: 0, max: 20 },
  ];
  const death = (life: number, food: number, air: number) => [
    { id: "stat_4" as const, value: life, max: 20 },
    { id: "stat_8" as const, value: food, max: 20 },
    { id: "stat_2" as const, value: air, max: 20 },
  ];

  it("reports no anchor from a single death, then the consistently depleted stat", () => {
    const learner = new MortalityLearner(declared);
    learner.recordDeath(death(0, 14, 20));
    assert.equal(learner.anchor(), null);
    assert.equal(MIN_DEATHS, 2);
    learner.recordDeath(death(0, 6, 20));
    const anchor = learner.anchor();
    assert.ok(anchor);
    assert.equal(anchor.stat, "stat_4");
    assert.equal(anchor.deaths, 2);
    assert.ok(
      anchor.confidence > 0.6 && anchor.confidence < 0.7,
      `confidence ${anchor.confidence}`,
    );
  });

  it("grows confidence with consistent deaths and survives a round trip", () => {
    const learner = new MortalityLearner(declared);
    for (let i = 0; i < 9; i++) learner.recordDeath(death(0, 10 + (i % 5), 20));
    const before = learner.anchor();
    assert.ok(before && before.confidence > 0.85);
    const copy = new MortalityLearner(declared);
    copy.load(learner.toRecord());
    assert.deepEqual(copy.anchor(), before);
  });
});

describe("memory store", () => {
  let dataDir: string;
  before(async () => {
    dataDir = await mkdtemp(join(tmpdir(), "golem-memory-"));
  });
  after(async () => {
    await rm(dataDir, { recursive: true, force: true });
  });

  it("persists tags and the mortality record per world and reloads them", async () => {
    const stats: StatDeclaration[] = [{ id: "stat_4", min: 0, max: 20 }];
    const first = await openMemoryStore({ dataDir, worldId: "w1", stats });
    first.tags.tag(LAVA, "lethal-contact", 3);
    first.mortality.recordDeath([{ id: "stat_4", value: 0, max: 20 }]);
    first.mortality.recordDeath([{ id: "stat_4", value: 0, max: 20 }]);
    await first.persist();

    const again = await openMemoryStore({ dataDir, worldId: "w1", stats });
    assert.equal(again.tags.has(LAVA, "lethal-contact"), true);
    assert.equal(again.mortality.anchor()?.stat, "stat_4");

    const other = await openMemoryStore({ dataDir, worldId: "w2", stats });
    assert.equal(other.tags.has(LAVA, "lethal-contact"), false);
  });
});
