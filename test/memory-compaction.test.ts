/**
 * Reflection compaction (P4): a raw episodic window is distilled into lessons and the raw window is
 * discarded from the in-memory log, WITHOUT losing anything retrievable — the lessons land in the
 * store retrieval reads. Plus the log's prune seam never drops un-flushed (on-disk-missing) records.
 */

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";

import { compactInto, heuristicDistiller } from "../src/memory/compaction.js";
import { LessonStore } from "../src/memory/lessons.js";
import { openOutcomeLog, type OutcomeLog } from "../src/memory/outcome-log.js";
import { retrieveLessons } from "../src/memory/retrieval.js";

const POS = { x: 0, y: 64, z: 0 };

describe("compaction — distil then discard, retrieval intact", () => {
  let dir: string;
  let log: OutcomeLog;

  before(async () => {
    dir = await mkdtemp(join(tmpdir(), "golem-compaction-"));
    log = await openOutcomeLog({ dataDir: dir, worldId: "w" });
  });

  after(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("distils a window into lessons, adds them to the store, and prunes the raw records", async () => {
    // A window with two clear trends: cause_3 killed three times, skill_x failed twice.
    for (let i = 0; i < 3; i++) {
      log.append(
        "died",
        { position: POS, cause: "cause_3", source: { kind: "unattributed" }, statsAtDeath: [] },
        i,
      );
      log.append("respawned", { position: POS }, i);
    }
    log.append(
      "skill_run",
      { skillId: "skill_x", args: {}, outcome: "failed", retries: 0, durationMs: 1 },
      10,
    );
    log.append(
      "skill_run",
      { skillId: "skill_x", args: {}, outcome: "failed", retries: 0, durationMs: 1 },
      11,
    );
    const total = log.all().length;
    await log.flush(); // only flushed records are prunable

    const lessons = new LessonStore();
    const beforeSeq = log.all()[total - 1]!.seq + 1;
    const result = compactInto(log, lessons, { beforeSeq, minWindow: 1 });

    // Two trends → at least two lessons, both opaque and retrievable.
    assert.ok(result.lessons.length >= 2, "distilled the two trends");
    assert.equal(result.rawCount, total);
    const causeHit = retrieveLessons("cause_3", lessons.all(), 5);
    assert.ok(
      causeHit.some((l) => l.text.includes("cause_3")),
      "cause lesson is retrievable",
    );
    const skillHit = retrieveLessons("skill_x", lessons.all(), 5);
    assert.ok(
      skillHit.some((l) => l.text.includes("skill_x")),
      "skill lesson is retrievable",
    );

    // The raw window is discarded from memory; the distillation replaced it.
    assert.equal(log.all().length, 0, "raw window pruned from the in-memory log");
  });

  it("prune never drops un-flushed records (they are not yet on disk)", async () => {
    const dir2 = await mkdtemp(join(tmpdir(), "golem-prune-"));
    const log2 = await openOutcomeLog({ dataDir: dir2, worldId: "w" });
    log2.append("respawned", { position: POS }, 0);
    log2.append("respawned", { position: POS }, 1);
    // Nothing flushed yet → prune is a no-op even for a high cutoff.
    const removed = log2.prune(999);
    assert.equal(removed, 0);
    assert.equal(log2.all().length, 2);
    await rm(dir2, { recursive: true, force: true });
  });
});

describe("heuristic distiller — only real trends become lessons", () => {
  it("ignores one-off events and summarises repeats", () => {
    const rec = (seq: number, cause: string) => ({
      seq,
      tick: seq,
      wallClock: new Date().toISOString(),
      kind: "died" as const,
      payload: {
        position: POS,
        cause,
        source: { kind: "unattributed" as const },
        statsAtDeath: [],
      },
    });
    // cause_a twice (a trend), cause_b once (a one-off).
    const lessons = heuristicDistiller([rec(0, "cause_a"), rec(1, "cause_a"), rec(2, "cause_b")]);
    assert.equal(lessons.length, 1);
    assert.ok(lessons[0]!.text.includes("cause_a"));
  });
});
