import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";

import { openLabelTable } from "../src/adapter/label-table.js";

describe("label table", () => {
  let dataDir: string;
  before(async () => {
    dataDir = await mkdtemp(join(tmpdir(), "golem-labels-"));
  });
  after(async () => {
    await rm(dataDir, { recursive: true, force: true });
  });

  it("mints stable ids per (kind, key) that are neither counters nor reused across kinds", async () => {
    const { minter } = await openLabelTable({ dataDir, worldId: "w1", seed: "fixed-seed" });
    const a = minter.mint("block", "stone");
    const b = minter.mint("block", "dirt");
    const c = minter.mint("entity", "stone");
    assert.equal(minter.mint("block", "stone"), a);
    assert.notEqual(a, b);
    assert.match(a, /^block_\d+$/);
    assert.match(c, /^entity_\d+$/);
    // Not a first-seen counter: the first two blocks are not block_1 and block_2.
    assert.notDeepEqual([a, b], ["block_1", "block_2"]);
  });

  it("is reproducible from (seed, first-seen order) and survives a reload", async () => {
    const first = await openLabelTable({ dataDir, worldId: "w2", seed: "seed-two" });
    const ids = ["grass", "stone", "water", "lava"].map((k) => first.minter.mint("block", k));
    await first.minter.persist();

    const reloaded = await openLabelTable({ dataDir, worldId: "w2" });
    assert.deepEqual(
      ["grass", "stone", "water", "lava"].map((k) => reloaded.minter.mint("block", k)),
      ids,
    );
    const file = JSON.parse(await readFile(join(dataDir, "w2", "labels.json"), "utf8"));
    assert.equal(file.seed, "seed-two");
    assert.equal(file.entries.length, 4);

    const replay = await openLabelTable({
      dataDir: join(dataDir, "other"),
      worldId: "w2",
      seed: "seed-two",
    });
    assert.deepEqual(
      ["grass", "stone", "water", "lava"].map((k) => replay.minter.mint("block", k)),
      ids,
    );
  });

  it("gives a new world an empty table with its own seed", async () => {
    const one = await openLabelTable({ dataDir, worldId: "w3" });
    const two = await openLabelTable({ dataDir, worldId: "w4" });
    one.minter.mint("item", "diamond");
    assert.equal(two.view.entries().length, 0);
    assert.notEqual(one.minter.mint("item", "diamond"), two.minter.mint("item", "diamond"));
  });

  it("reverse view resolves and unrelabels only what was minted", async () => {
    const { minter, view } = await openLabelTable({ dataDir, worldId: "w5", seed: "s" });
    const creeper = minter.mint("entity", "creeper");
    assert.deepEqual(view.resolve(creeper), { kind: "entity", key: "creeper" });
    assert.equal(view.resolve("entity_999999"), undefined);
    assert.equal(
      view.unrelabel(`${creeper} exploded near block_424242`),
      "<creeper> exploded near block_424242",
    );
  });
});
