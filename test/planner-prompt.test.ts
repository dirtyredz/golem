/**
 * Bounded context (ADR-006, docs/GOTCHAS.md "Cost bombs"). The assembled prompt must stay ~flat no
 * matter how much history accrues — that is what makes lifetime cost = decisions × flat per-call
 * cost instead of O(n²). This feeds `assemblePrompt` ever-growing failures, lessons, signatures, and
 * world size, and asserts the serialized prompt does not grow with them.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { Snapshot } from "../src/adapter/index.js";
import type { LessonRecord } from "../src/memory/lessons.js";
import type { SkillSignature } from "../src/skills/signature.js";
import { assemblePrompt, CAPS } from "../src/planner/prompt.js";

function snapshot(entities: number, blocks: number): Snapshot {
  return {
    tick: 100,
    capturedAt: 0,
    self: {
      position: { x: 1.5, y: 64, z: -2.5 },
      orientation: { yaw: 0, pitch: 0 },
      velocity: { x: 0, y: 0, z: 0 },
      stats: [{ id: "stat_4", value: 20, max: 20 }],
      attrs: [],
      held: null,
      equipment: [],
    },
    entities: Array.from({ length: entities }, (_, i) => ({
      handle: `e${i}` as const,
      type: `entity_${i}` as const,
      position: { x: i, y: 64, z: i },
      relative: { x: i, y: 0, z: i },
      velocity: { x: 0, y: 0, z: 0 },
      attrs: [],
    })),
    blocks: Array.from({ length: blocks }, (_, i) => ({
      pos: { x: i, y: 63, z: 0 },
      type: `block_${i % 20}` as const,
    })),
    inventory: { capacity: 36, slots: [], activeSlot: 0 },
    hud: { effects: [], container: null, combine: null, dayPhase: 0.5 },
    teaching: [],
    bounds: {
      volume: { halfX: 16, halfY: 8, halfZ: 16 },
      maxEntities: 32,
      maxBlocks: 512,
      entitiesTruncated: entities > 32,
      blocksTruncated: blocks > 512,
    },
  };
}

function lessons(n: number): LessonRecord[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `lesson_${i}`,
    text: `entity_${i % 30} does something at range ${i}`,
    confidence: 0.5,
    tick: i,
  }));
}

function signatures(n: number): SkillSignature[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `skill_${i}`,
    description: `does thing number ${i} with the world`,
    args: [{ name: "x", description: "an argument" }],
  }));
}

function size(input: Parameters<typeof assemblePrompt>[0]): number {
  return JSON.stringify(assemblePrompt(input)).length;
}

describe("bounded-context prompt assembly", () => {
  it("does not grow as failures, lessons, signatures, and world size explode", () => {
    const small = size({
      trigger: "bootstrap",
      snapshot: snapshot(2, 10),
      goal: "entity_7 explore",
      recentFailures: ["one failed"],
      lessons: lessons(3),
      signatures: signatures(2),
    });
    const huge = size({
      trigger: "bootstrap",
      snapshot: snapshot(500, 5000),
      goal: "entity_7 explore",
      recentFailures: Array.from({ length: 5000 }, (_, i) => `failure number ${i}`),
      lessons: lessons(5000),
      signatures: signatures(5000),
    });
    // The huge case is larger only by the bounded top-K deltas, never proportional to history.
    assert.ok(huge < small * 3, `prompt grew unbounded: small=${small} huge=${huge}`);
    // And two runs with wildly different history sizes must be within a small constant of each other.
    const another = size({
      trigger: "bootstrap",
      snapshot: snapshot(500, 5000),
      goal: "entity_7 explore",
      recentFailures: Array.from({ length: 50 }, (_, i) => `failure number ${i}`),
      lessons: lessons(50),
      signatures: signatures(50),
    });
    assert.ok(Math.abs(huge - another) < 2000, `unstable size: ${another} vs ${huge}`);
  });

  it("caps failures, lessons, and signatures to their fixed limits", () => {
    const prompt = assemblePrompt({
      trigger: "periodic",
      snapshot: snapshot(500, 5000),
      goal: "entity_5 goal",
      recentFailures: Array.from({ length: 100 }, (_, i) => `fail ${i}`),
      lessons: lessons(100),
      signatures: signatures(100),
    });
    const user = prompt.user;
    // Failures: only the last CAPS.failures appear.
    const failureLines = user.split("\n").filter((l) => l.startsWith("- fail "));
    assert.equal(failureLines.length, CAPS.failures);
    // Lessons: retrieval returns at most CAPS.lessons.
    const lessonLines = user.split("\n").filter((l) => /^- entity_\d+ does something/.test(l));
    assert.ok(lessonLines.length <= CAPS.lessons, `${lessonLines.length} lessons`);
    // Signatures block is capped and lives in the cached system prefix.
    const sigBlock = prompt.system.find((b) => b.text.startsWith("Skill library"));
    assert.ok(sigBlock?.cache, "signature block must be cached");
    const sigLines = (sigBlock?.text.match(/\n- skill_/g) ?? []).length;
    assert.ok(sigLines <= CAPS.signatures, `${sigLines} signatures`);
  });
});
