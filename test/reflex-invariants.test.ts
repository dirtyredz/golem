import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { ActionRequest, BlockTypeId, Vec3 } from "../src/adapter/index.js";
import { TagStore } from "../src/memory/tags.js";
import { checkInvariants, type GuardProbe } from "../src/reflex/invariants/guard.js";
import { isLethalContact, navigationCostsFrom } from "../src/reflex/invariants/lethal-contact.js";
import { isUnderfoot } from "../src/reflex/invariants/underfoot.js";

const LAVA: BlockTypeId = "block_142";
const MAGMA: BlockTypeId = "block_77";
const STONE: BlockTypeId = "block_9";

describe("invariant: lethal contact", () => {
  it("derives the cost table from tags: lethal → impassable, harmful → penalty, lethal wins", () => {
    const tags = new TagStore();
    tags.tag(LAVA, "harmful-contact", 1);
    tags.tag(LAVA, "lethal-contact", 2);
    tags.tag(MAGMA, "harmful-contact", 3);
    const costs = navigationCostsFrom(tags, 40);
    assert.deepEqual(costs.impassable, [LAVA]);
    assert.deepEqual(costs.penalties, [{ type: MAGMA, cost: 40 }]);
    assert.ok(Object.isFrozen(costs) && Object.isFrozen(costs.impassable));
  });

  it("has no knob that can make a lethal block passable", () => {
    const tags = new TagStore();
    tags.tag(LAVA, "lethal-contact", 1);
    assert.deepEqual(navigationCostsFrom(tags, 0).impassable, [LAVA]);
    assert.equal(isLethalContact(tags, LAVA), true);
    assert.equal(isLethalContact(tags, STONE), false);
    assert.equal(isLethalContact(tags, null), false);
  });
});

describe("invariant: never remove the block underfoot", () => {
  const self: Vec3 = { x: 10.4, y: 64, z: -3.7 };
  it("recognises the supporting voxel and every column the footprint straddles", () => {
    assert.equal(isUnderfoot(self, { x: 10, y: 63, z: -4 }), true);
    // 10.4 ± 0.3 → columns 10 only; -3.7 ± 0.3 → columns -4 only.
    assert.equal(isUnderfoot(self, { x: 11, y: 63, z: -4 }), false);
    assert.equal(isUnderfoot({ x: 10.9, y: 64, z: -3.5 }, { x: 11, y: 63, z: -4 }), true);
  });
  it("is not fooled by the block beside, above, or two below", () => {
    assert.equal(isUnderfoot(self, { x: 10, y: 64, z: -4 }), false);
    assert.equal(isUnderfoot(self, { x: 10, y: 62, z: -4 }), false);
    assert.equal(isUnderfoot(self, { x: 12, y: 63, z: -4 }), false);
  });
  it("counts the voxel the feet are inside when standing on a partial block", () => {
    const onSlab: Vec3 = { x: 0.5, y: 10.5, z: 0.5 };
    assert.equal(isUnderfoot(onSlab, { x: 0, y: 10, z: 0 }), true);
    assert.equal(isUnderfoot(onSlab, { x: 0, y: 9, z: 0 }), true);
    assert.equal(isUnderfoot(onSlab, { x: 0, y: 11, z: 0 }), false);
  });
});

describe("invariant guard", () => {
  const tags = new TagStore();
  tags.tag(LAVA, "lethal-contact", 1);
  const world = new Map<string, BlockTypeId>([
    ["0,63,0", STONE],
    ["5,63,5", LAVA],
    ["7,64,7", LAVA],
    ["7,63,7", STONE],
  ]);
  const probe: GuardProbe = {
    selfPosition: async () => ({ x: 0.5, y: 64, z: 0.5 }),
    blockTypeAt: async (p) => world.get(`${p.x},${p.y},${p.z}`) ?? null,
  };

  it("refuses to break the block underfoot and allows any other break", async () => {
    const underfoot: ActionRequest = { kind: "break", pos: { x: 0, y: 63, z: 0 } };
    const beside: ActionRequest = { kind: "break", pos: { x: 1, y: 63, z: 0 } };
    assert.deepEqual(await checkInvariants(underfoot, tags, probe), {
      ok: false,
      reason: "blocked",
    });
    assert.deepEqual(await checkInvariants(beside, tags, probe), { ok: true });
  });

  it("refuses to navigate onto or into a lethal-contact voxel, allows the rest", async () => {
    const onto: ActionRequest = {
      kind: "navigate",
      target: { kind: "point", pos: { x: 5.5, y: 64, z: 5.5 } },
    };
    const into: ActionRequest = {
      kind: "navigate",
      target: { kind: "point", pos: { x: 7.5, y: 64.2, z: 7.5 } },
    };
    const fine: ActionRequest = {
      kind: "navigate",
      target: { kind: "point", pos: { x: 0.5, y: 64, z: 0.5 } },
    };
    assert.deepEqual(await checkInvariants(onto, tags, probe), {
      ok: false,
      reason: "unreachable",
    });
    assert.deepEqual(await checkInvariants(into, tags, probe), {
      ok: false,
      reason: "unreachable",
    });
    assert.deepEqual(await checkInvariants(fine, tags, probe), { ok: true });
    assert.deepEqual(await checkInvariants({ kind: "wait", durationMs: 1 }, tags, probe), {
      ok: true,
    });
  });
});
