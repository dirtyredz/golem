/**
 * The skill library runtime: the sandboxed executor (hard timeout, catch-all, external cancel), the
 * signature index, and top-K retrieval.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { GameAdapter } from "../src/adapter/index.js";
import { retrieve } from "../src/memory/retrieval.js";
import { executeSkill } from "../src/skills/executor.js";
import { SignatureIndex, type SkillModule } from "../src/skills/signature.js";

/** The executor never touches the adapter in these skills; a bare stub is enough. */
const world = {} as unknown as GameAdapter;

function skill(id: string, run: SkillModule["run"]): SkillModule {
  return { signature: { id, description: `${id} skill`, args: [] }, run };
}

describe("skill executor sandbox", () => {
  it("reports done for a skill that resolves", async () => {
    const mod = skill("ok", async () => ({ status: "done", detail: "fine" }));
    const res = await executeSkill(mod, { world, args: {}, timeoutMs: 1000 });
    assert.equal(res.outcome, "done");
    assert.equal(res.detail, "fine");
  });

  it("reports failed for a skill that reports failed", async () => {
    const mod = skill("bad", async () => ({ status: "failed", detail: "nope" }));
    const res = await executeSkill(mod, { world, args: {}, timeoutMs: 1000 });
    assert.equal(res.outcome, "failed");
    assert.equal(res.reason, "nope");
  });

  it("reports failed/threw for a skill that throws", async () => {
    const mod = skill("boom", async () => {
      throw new Error("kaboom");
    });
    const res = await executeSkill(mod, { world, args: {}, timeoutMs: 1000 });
    assert.equal(res.outcome, "failed");
    assert.equal(res.reason, "threw");
    assert.equal(res.detail, "kaboom");
  });

  it("enforces a hard timeout on a skill that would run forever", async () => {
    const mod = skill("hang", async (_w, ctx) => {
      // A cooperative skill that awaits; the timeout aborts ctx.sleep.
      await ctx.sleep(60_000);
      return { status: "done" };
    });
    const start = Date.now();
    const res = await executeSkill(mod, { world, args: {}, timeoutMs: 40 });
    assert.equal(res.outcome, "failed");
    assert.equal(res.reason, "timeout");
    assert.ok(Date.now() - start < 5_000, "returned promptly at the timeout, not after 60s");
  });

  it("reports cancelled when an external signal aborts mid-run", async () => {
    const controller = new AbortController();
    const mod = skill("cancelme", async (_w, ctx) => {
      await ctx.sleep(60_000);
      return { status: "done" };
    });
    const p = executeSkill(mod, { world, args: {}, timeoutMs: 60_000, signal: controller.signal });
    controller.abort();
    const res = await p;
    assert.equal(res.outcome, "cancelled");
    assert.equal(res.reason, "cancelled");
  });
});

describe("signature index", () => {
  it("registers, reads, and exposes signatures and retrievables", () => {
    const index = new SignatureIndex();
    index.set({
      signature: { id: "wander", description: "move to an open spot ahead", args: [] },
      run: async () => ({ status: "done" }),
    });
    index.set({
      signature: { id: "dig_down", description: "break the block below", args: [] },
      run: async () => ({ status: "done" }),
    });
    assert.equal(index.count(), 2);
    assert.ok(index.has("wander"));
    assert.equal(index.get("wander")?.signature.description, "move to an open spot ahead");
    assert.deepEqual(
      index
        .signatures()
        .map((s) => s.id)
        .sort(),
      ["dig_down", "wander"],
    );
    assert.equal(index.retrievable().length, 2);
  });
});

describe("top-K retrieval", () => {
  it("ranks by opaque-id and keyword overlap and returns at most k", () => {
    const candidates = [
      { id: "a", text: "entity_7 rushes then bursts when close" },
      { id: "b", text: "block_142 hurts on contact" },
      { id: "c", text: "entity_7 flees from light" },
      { id: "d", text: "nothing relevant here" },
    ];
    const top = retrieve("what does entity_7 do", candidates, 2);
    assert.equal(top.length, 2);
    assert.deepEqual(top.map((c) => c.id).sort(), ["a", "c"]);
    assert.equal(retrieve("entity_7", candidates, 0).length, 0);
    assert.equal(retrieve("totally unrelated xyzzy", candidates, 5).length, 0);
  });
});
