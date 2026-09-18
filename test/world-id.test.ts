import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { deriveWorldId, readWorldIdentity } from "../src/mc/world-id.js";

const conn = { host: "localhost", port: 25565, version: "1.21.4" };

describe("world id", () => {
  it("reads hashedSeed and dimension name from a 1.21.4-shaped login packet", () => {
    const identity = readWorldIdentity({
      entityId: 1,
      worldState: { dimension: 0, name: "minecraft:overworld", hashedSeed: [12, 34] },
    });
    assert.deepEqual(identity, { hashedSeed: "12:34", dimensionName: "minecraft:overworld" });
  });

  it("tolerates a packet without the fields", () => {
    assert.deepEqual(readWorldIdentity({}), { hashedSeed: null, dimensionName: null });
    assert.deepEqual(readWorldIdentity(null), { hashedSeed: null, dimensionName: null });
  });

  it("is deterministic per world and changes when the seed or server changes", () => {
    const a = deriveWorldId(conn, { hashedSeed: "1:2", dimensionName: "d" });
    assert.equal(a, deriveWorldId(conn, { hashedSeed: "1:2", dimensionName: "d" }));
    assert.match(a, /^[0-9a-f]{16}$/);
    assert.notEqual(a, deriveWorldId(conn, { hashedSeed: "1:3", dimensionName: "d" }));
    assert.notEqual(
      a,
      deriveWorldId({ ...conn, port: 25566 }, { hashedSeed: "1:2", dimensionName: "d" }),
    );
  });
});
