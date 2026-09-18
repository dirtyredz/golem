import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { AdapterEvent, OpaqueKind } from "../src/adapter/index.js";
import { findRawStrings, isContractString, relabelText } from "../src/mc/string-filter.js";

describe("string-channel audit", () => {
  it("passes every kind of string the contract itself uses", () => {
    for (const s of ["block_142", "e12", "c3", "a-1", "navigate", "unattributed", "+x", "done"]) {
      assert.equal(isContractString(s), true, s);
    }
    assert.equal(isContractString("00000000-0000-4000-8000-000000000000"), true);
  });

  it("finds a raw game string anywhere in an event and reports its path", () => {
    const clean: AdapterEvent = {
      kind: "damaged",
      tick: 1,
      stat: "stat_4",
      delta: -2,
      cause: "cause_9",
      source: { kind: "entity", handle: "e1", type: "entity_7" },
    };
    assert.deepEqual(findRawStrings(clean), []);
    const leaky = { ...clean, source: { kind: "entity", handle: "e1", type: "creeper" } };
    assert.deepEqual(findRawStrings(leaky), ['$.source.type="creeper"']);
    assert.deepEqual(findRawStrings({ a: [{ b: "Diamond Sword" }] }), ['$.a[0].b="Diamond Sword"']);
  });
});

describe("teaching text relabeling (off on the rig)", () => {
  it("replaces known names with minted ids and blanks every other word", () => {
    const names: [OpaqueKind, string][] = [
      ["item", "diamond"],
      ["block", "diamond_ore"],
      ["entity", "creeper"],
    ];
    const mint = (kind: OpaqueKind, key: string): string =>
      `${kind}_${[...key].reduce((n, ch) => n + ch.charCodeAt(0), 0)}`;
    const out = relabelText("Mine 3 diamond_ore to get diamond; beware the Creeper!", names, mint);
    assert.equal(
      out,
      `_ 3 ${mint("block", "diamond_ore")} _ _ ${mint("item", "diamond")}; _ _ ${mint("entity", "creeper")}!`,
    );
    assert.deepEqual(findRawStrings(out.split(/[^a-z0-9_]+/i).filter((w) => w.length > 1)), []);
  });
});
