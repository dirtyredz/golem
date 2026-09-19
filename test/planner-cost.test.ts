/**
 * P4 cost hardening: the per-hour spend hard-stop trips at the threshold and resumes once the window
 * rolls (and is fully disabled at limit 0, the shipped default); and the prompt-caching breakpoint is
 * placed on the last stable system block (the fix's mechanism — whether the API then caches depends on
 * the model's minimum-prefix floor, documented in ADR-028 / GOTCHAS).
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createHourlyBudget, HOUR_MS } from "../src/planner/budget.js";
import { toCachedSystemParam } from "../src/planner/caching.js";
import { cachedSystemBlocks } from "../src/planner/prompt.js";

describe("hourly budget hard-stop", () => {
  it("is disabled at limit 0 — never over budget however much is spent", () => {
    const b = createHourlyBudget(0);
    b.record(1000);
    assert.equal(b.overBudget(), false);
    assert.equal(b.spentLastHour(), 0);
    assert.equal(b.msUntilUnder(), 0);
  });

  it("trips at the threshold and resumes after the window rolls", () => {
    let t = 1000;
    const now = () => t;
    const b = createHourlyBudget(1.0, HOUR_MS, now);

    b.record(0.4);
    t = 2000;
    b.record(0.4);
    assert.equal(b.overBudget(), false); // 0.8 < 1.0

    t = 3000;
    b.record(0.4); // 1.2 ≥ 1.0
    t = 4000;
    assert.equal(b.overBudget(), true);
    assert.ok(b.msUntilUnder() > 0, "reports time until the window frees");

    // Advance past the window (beyond the LAST charge at t=3000): every charge ages out, spend
    // returns to zero, the planner resumes.
    t = 3000 + HOUR_MS + 1;
    assert.equal(b.overBudget(), false);
    assert.equal(b.spentLastHour(), 0);
    assert.equal(b.msUntilUnder(), 0);
  });

  it("resumes partially as the oldest charge alone ages out", () => {
    let t = 0;
    const now = () => t;
    const b = createHourlyBudget(1.0, HOUR_MS, now);
    b.record(0.6, 0);
    b.record(0.6, 1000); // total 1.2, over
    t = 2000;
    assert.equal(b.overBudget(), true);
    // Once the first 0.6 charge (at t=0) expires, remaining 0.6 < 1.0.
    t = HOUR_MS + 1;
    assert.equal(b.overBudget(), false);
  });
});

describe("prompt caching breakpoint placement", () => {
  it("marks the LAST cacheable block with an ephemeral breakpoint", () => {
    const params = toCachedSystemParam([
      { text: "frame", cache: true },
      { text: "signatures", cache: true },
    ]);
    assert.equal(params[0]!.cache_control, undefined);
    assert.deepEqual(params[1]!.cache_control, { type: "ephemeral" });
    assert.equal(params[0]!.type, "text");
  });

  it("marks the last CACHEABLE block even when a volatile block trails the system list", () => {
    const params = toCachedSystemParam([
      { text: "frame", cache: true },
      { text: "volatile", cache: false },
    ]);
    assert.deepEqual(params[0]!.cache_control, { type: "ephemeral" });
    assert.equal(params[1]!.cache_control, undefined);
  });

  it("places no breakpoint when nothing is cacheable", () => {
    const params = toCachedSystemParam([{ text: "x", cache: false }]);
    assert.equal(params[0]!.cache_control, undefined);
  });

  it("the assembled system prefix is two cacheable blocks (frame + signatures)", () => {
    const blocks = cachedSystemBlocks([]);
    assert.equal(blocks.length, 2);
    assert.ok(blocks.every((b) => b.cache));
    // The signatures block is the last one, so it carries the breakpoint.
    const params = toCachedSystemParam(blocks);
    assert.deepEqual(params[1]!.cache_control, { type: "ephemeral" });
  });
});
