/**
 * The episodic outcome log's envelope + discriminated schema (the dashboard's contract, ADR-024),
 * its append-only persistence, and the semantic lessons store + top-K lesson retrieval.
 */

import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";

import { LessonStore } from "../src/memory/lessons.js";
import { openOutcomeLog } from "../src/memory/outcome-log.js";
import { retrieveLessons } from "../src/memory/retrieval.js";

describe("outcome log", () => {
  let dataDir: string;
  before(async () => {
    dataDir = await mkdtemp(join(tmpdir(), "golem-log-"));
  });
  after(async () => {
    await rm(dataDir, { recursive: true, force: true });
  });

  it("assigns the common envelope and discriminates by kind", async () => {
    const log = await openOutcomeLog({ dataDir, worldId: "w1" });
    const decision = log.append(
      "decision",
      {
        trigger: "bootstrap",
        hard: false,
        model: "claude-haiku-4-5",
        goal: "explore",
        rationale: "nothing seen yet",
        skill: { mode: "selected", id: "wander" },
        tokens: { input: 100, output: 20, cached: 0 },
        costUsd: 0.0002,
      },
      42,
    );
    assert.equal(decision.seq, 0);
    assert.equal(decision.tick, 42);
    assert.equal(decision.kind, "decision");
    assert.match(decision.wallClock, /^\d{4}-\d{2}-\d{2}T/);
    assert.equal(decision.payload.skill?.id, "wander");

    const run = log.append(
      "skill_run",
      {
        skillId: "wander",
        args: { maxDistance: 8 },
        outcome: "done",
        retries: 0,
        durationMs: 1200,
      },
      43,
    );
    assert.equal(run.seq, 1);
    assert.equal(run.kind, "skill_run");

    log.append(
      "died",
      {
        position: { x: 0, y: 64, z: 0 },
        cause: null,
        source: { kind: "unattributed" },
        statsAtDeath: [],
      },
      44,
    );
    log.append("respawned", { position: { x: 1, y: 64, z: 1 } }, 45);

    assert.equal(log.all().length, 4);
    assert.equal(log.ofKind("decision").length, 1);
    assert.equal(log.recent(2).length, 2);
    assert.equal(log.recent(2)[0]!.kind, "died");
  });

  it("persists append-only as JSONL and reloads with monotonic seq", async () => {
    const first = await openOutcomeLog({ dataDir, worldId: "w2" });
    first.append("respawned", { position: { x: 0, y: 0, z: 0 } }, 1);
    first.append("respawned", { position: { x: 0, y: 0, z: 0 } }, 2);
    await first.flush();
    await first.flush(); // idempotent — nothing new to write

    const raw = await readFile(join(dataDir, "w2", "outcome-log.jsonl"), "utf8");
    assert.equal(raw.trim().split("\n").length, 2);

    const again = await openOutcomeLog({ dataDir, worldId: "w2" });
    assert.equal(again.all().length, 2);
    const next = again.append("respawned", { position: { x: 0, y: 0, z: 0 } }, 3);
    assert.equal(next.seq, 2, "seq continues across restarts");
    await again.flush();
    const raw2 = await readFile(join(dataDir, "w2", "outcome-log.jsonl"), "utf8");
    assert.equal(raw2.trim().split("\n").length, 3, "appended, not rewritten");
  });
});

describe("lessons store and retrieval", () => {
  it("adds, supersedes, round-trips, and retrieves top-K by relevance", () => {
    const store = new LessonStore();
    const a = store.add({ text: "entity_7 bursts when within 3", confidence: 0.6, tick: 1 });
    store.add({ text: "block_142 hurts on contact", confidence: 0.8, tick: 2 });
    store.add({ text: "entity_7 is faster at night", confidence: 0.9, tick: 3, supersedes: a.id });

    // Superseded lessons drop out of the live set.
    assert.equal(store.all().length, 2);
    assert.ok(!store.all().some((l) => l.id === a.id));

    // Round-trip through persistence.
    const copy = new LessonStore();
    copy.load(store.toRecords());
    assert.equal(copy.all().length, 2);

    const top = retrieveLessons("what does entity_7 do", store.all(), 1);
    assert.equal(top.length, 1);
    assert.match(top[0]!.text, /entity_7/);
  });
});
