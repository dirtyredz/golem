import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { applyCosts } from "../src/mc/actions/navigation.js";

// The pure half of the tag → cost-table seam: opaque ids resolve through the body's reverse view
// to registry ids, which land in pathfinder's `blocksToAvoid` (impassable) or the penalty map.
describe("mc navigation cost table", () => {
  const registry = new Map([
    ["lava", 10],
    ["magma_block", 11],
    ["stone", 1],
  ]);
  const reverse = new Map([
    ["block_142", "lava"],
    ["block_77", "magma_block"],
  ]);
  const resolve = (id: string): string | undefined => reverse.get(id);
  const registryId = (key: string): number | undefined => registry.get(key);

  it("maps impassable ids into blocksToAvoid and penalties into the step-cost map", () => {
    const target = {
      blocksToAvoid: new Set<number>([99]),
      penaltyByType: new Map<number, number>(),
    };
    const report = applyCosts(
      target,
      { impassable: ["block_142"], penalties: [{ type: "block_77", cost: 40 }] },
      resolve,
      registryId,
    );
    assert.deepEqual(report, { applied: 2, unresolved: 0 });
    assert.deepEqual([...target.blocksToAvoid], [10], "previous contents replaced, no instinct");
    assert.deepEqual([...target.penaltyByType], [[11, 40]]);
  });

  it("counts ids the body never minted as unresolved and clamps a penalty below impassable", () => {
    const target = { blocksToAvoid: new Set<number>(), penaltyByType: new Map<number, number>() };
    const report = applyCosts(
      target,
      { impassable: ["block_1"], penalties: [{ type: "block_77", cost: 500 }] },
      resolve,
      registryId,
    );
    assert.deepEqual(report, { applied: 1, unresolved: 1 });
    assert.equal(target.penaltyByType.get(11), 99);
  });
});
