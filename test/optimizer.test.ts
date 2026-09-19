/**
 * The optimizer (P4): the fitness function rewards progress-per-effort and NOT standing still; the
 * bandit and hill-climb propose valid in-schema candidates; the optimizer proposes into the ratchet's
 * candidate slot without reimplementing accept/revert; and the log rate metrics compute as expected.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { Bandit } from "../src/optimizer/bandit.js";
import { CANDIDATE_IDS } from "../src/optimizer/candidates.js";
import { optimizerFitness } from "../src/optimizer/fitness.js";
import { initHillClimb, proposeHillClimb, reportHillClimb } from "../src/optimizer/hillclimb.js";
import { startOptimizer, type OptimizerRatchet } from "../src/optimizer/optimizer.js";
import { decisionsPerHour, deathsPerHour, ratesPerHour, rateTrend } from "../src/memory/rates.js";
import type { DecisionTrigger, OutcomeRecord } from "../src/memory/outcome-log-types.js";
import {
  applyParamPatch,
  DEFAULT_REFLEX_PARAMS,
  REFLEX_PARAM_KEYS,
  type ReflexParamPatch,
} from "../src/reflex/params.js";

const T0 = Date.parse("2026-09-18T00:00:00.000Z");
const iso = (ms: number): string => new Date(ms).toISOString();
const POS = { x: 0, y: 64, z: 0 };

function decisionRec(
  seq: number,
  wallMs: number,
  goal: string,
  opts: { trigger?: DecisionTrigger; tokens?: number } = {},
): OutcomeRecord {
  return {
    seq,
    tick: seq,
    wallClock: iso(wallMs),
    kind: "decision",
    payload: {
      trigger: opts.trigger ?? "periodic",
      hard: false,
      model: "test",
      goal,
      rationale: "",
      skill: null,
      tokens: { input: opts.tokens ?? 200, output: 40, cached: 0 },
      costUsd: 0.001,
    },
  };
}

function skillRec(
  seq: number,
  wallMs: number,
  skillId: string,
  outcome: "done" | "failed",
): OutcomeRecord {
  return {
    seq,
    tick: seq,
    wallClock: iso(wallMs),
    kind: "skill_run",
    payload: { skillId, args: {}, outcome, retries: 0, durationMs: 100 },
  };
}

function diedRec(seq: number, wallMs: number, cause: string | null = null): OutcomeRecord {
  return {
    seq,
    tick: seq,
    wallClock: iso(wallMs),
    kind: "died",
    payload: { position: POS, cause, source: { kind: "unattributed" }, statsAtDeath: [] },
  };
}

function respawnRec(seq: number, wallMs: number): OutcomeRecord {
  return { seq, tick: seq, wallClock: iso(wallMs), kind: "respawned", payload: { position: POS } };
}

function lessonRec(seq: number, wallMs: number): OutcomeRecord {
  return {
    seq,
    tick: seq,
    wallClock: iso(wallMs),
    kind: "lesson",
    payload: {
      lessonId: `l${seq}`,
      text: "x",
      sourceWindow: { fromSeq: 0, toSeq: seq },
      confidence: 0.5,
    },
  };
}

describe("optimizer fitness — progress-per-effort, not standing still", () => {
  it("scores an idle 'stand still in a hole' run at zero despite long survival", () => {
    // One long life, many decisions all chasing the same goal, nothing accomplished, no deaths.
    const records: OutcomeRecord[] = [respawnRec(0, T0)];
    for (let i = 1; i <= 10; i++) records.push(decisionRec(i, T0 + i * 30_000, "sit-in-hole"));
    const f = optimizerFitness(records);
    assert.equal(f.deaths, 0);
    assert.equal(f.progress, 0);
    assert.equal(f.score, 0); // survives forever but achieves nothing → zero
  });

  it("scores an exploring run that accomplishes things above the idle run", () => {
    const idle: OutcomeRecord[] = [respawnRec(0, T0)];
    for (let i = 1; i <= 10; i++) idle.push(decisionRec(i, T0 + i * 30_000, "sit-in-hole"));

    const exploring: OutcomeRecord[] = [
      respawnRec(0, T0),
      decisionRec(1, T0 + 20_000, "explore-north", { trigger: "novel" }),
      skillRec(2, T0 + 40_000, "walk", "done"),
      decisionRec(3, T0 + 60_000, "gather-item_5", { trigger: "goal_reached" }),
      skillRec(4, T0 + 80_000, "collect", "done"),
      lessonRec(5, T0 + 90_000),
      diedRec(6, T0 + 120_000, "cause_3"),
      respawnRec(7, T0 + 121_000),
      decisionRec(8, T0 + 140_000, "build-shelter"),
      skillRec(9, T0 + 160_000, "place", "done"),
    ];

    const idleScore = optimizerFitness(idle).score;
    const exploringFit = optimizerFitness(exploring);
    assert.ok(exploringFit.progress > 0, "exploring makes progress");
    assert.ok(exploringFit.novelty > 1, "exploring has breadth");
    assert.ok(exploringFit.score > idleScore, "exploring beats standing still");
    assert.ok(exploringFit.score > 0);
  });

  it("returns zero fitness for an empty window", () => {
    assert.equal(optimizerFitness([]).score, 0);
    assert.equal(optimizerFitness([respawnRec(0, T0)], 5).score, 0);
  });
});

describe("bandit — UCB1 over discrete candidates", () => {
  it("samples every untried arm first, then exploits the best, and round-trips its state", () => {
    const b = new Bandit(["a", "b", "c"]);
    assert.equal(b.allSampled(1), false);
    // Each select before any update returns a never-pulled arm.
    b.update(b.select(), 1); // a
    b.update(b.select(), 5); // b (best)
    b.update(b.select(), 2); // c
    assert.equal(b.allSampled(1), true);
    assert.equal(b.best(), "b");
    // Exploit: with equal counts, the highest mean (b) wins the next select.
    assert.equal(b.select(), "b");

    const restored = new Bandit(["a", "b", "c"], undefined, b.toState());
    assert.equal(restored.best(), "b");
    assert.equal(restored.pulls("b"), 1);
  });
});

describe("hill-climb — coordinate ascent proposes valid in-schema candidates", () => {
  it("proposes a single-key perturbation that stays in schema", () => {
    const s0 = initHillClimb(DEFAULT_REFLEX_PARAMS, 0);
    const { patch, params } = proposeHillClimb(s0);
    const keys = Object.keys(patch);
    assert.equal(keys.length, 1);
    // The proposed params are always a full, clamped, in-schema set.
    assert.doesNotThrow(() => applyParamPatch(DEFAULT_REFLEX_PARAMS, params as ReflexParamPatch));
  });

  it("adopts an improving candidate and advances keys when neither direction helps", () => {
    const s0 = initHillClimb(DEFAULT_REFLEX_PARAMS, 0);
    const improved = reportHillClimb(s0, 10); // score 10 > 0 → adopt, keep key/direction
    assert.ok(improved.bestScore === 10);
    assert.equal(improved.keyIndex, 0);

    // No improvement in +dir → flip to -dir (same key); still no improvement → next key.
    const flipped = reportHillClimb(s0, -1);
    assert.equal(flipped.direction, -1);
    assert.equal(flipped.keyIndex, 0);
    const advanced = reportHillClimb(flipped, -1);
    assert.equal(advanced.keyIndex, 1);
    assert.equal(advanced.direction, 1);
  });
});

describe("optimizer → ratchet wiring", () => {
  function fakeRatchet(): OptimizerRatchet & { pending: boolean; last: ReflexParamPatch | null } {
    return {
      pending: false,
      last: null,
      async setParamCandidate(patch: ReflexParamPatch): Promise<void> {
        this.last = patch;
        this.pending = true;
      },
      snapshot() {
        return { paramPending: this.pending };
      },
    };
  }

  it("proposes an in-schema candidate into the ratchet and never clobbers a pending trial", async () => {
    const records: OutcomeRecord[] = [];
    const log = { all: () => records };
    const ratchet = fakeRatchet();
    const opt = await startOptimizer({
      outcomeLog: log,
      ratchet,
      baseParams: DEFAULT_REFLEX_PARAMS,
      log: () => {},
      minTrialDecisions: 2,
      banditMinPulls: 1,
    });

    await opt.step();
    assert.ok(ratchet.last !== null, "a candidate was proposed");
    assert.equal(ratchet.pending, true);
    // Every key present and in-schema.
    assert.equal(Object.keys(ratchet.last!).length, REFLEX_PARAM_KEYS.length);
    assert.doesNotThrow(() => applyParamPatch(DEFAULT_REFLEX_PARAMS, ratchet.last!));

    // While pending, the optimizer does not clobber the trial.
    const before = ratchet.last;
    await opt.step();
    assert.equal(ratchet.last, before);

    // Resolve the trial and give it a window with enough decisions; the next step scores + proposes.
    ratchet.pending = false;
    records.push(decisionRec(0, T0, "g"), decisionRec(1, T0 + 1000, "g2"));
    await opt.step();
    assert.equal(ratchet.pending, true);
    assert.doesNotThrow(() => applyParamPatch(DEFAULT_REFLEX_PARAMS, ratchet.last!));
    assert.ok(CANDIDATE_IDS.length > 0);
  });
});

describe("log rate metrics", () => {
  it("computes decisions/hour and deaths/hour over the trailing window", () => {
    const records: OutcomeRecord[] = [
      decisionRec(0, T0 + 1000, "a"),
      decisionRec(1, T0 + 2000, "b"),
      decisionRec(2, T0 + 3000, "c"),
      diedRec(3, T0 + 4000),
    ];
    const at = T0 + 5000;
    assert.equal(decisionsPerHour(records, at), 3);
    assert.equal(deathsPerHour(records, at), 1);
  });

  it("buckets by clock hour and reads a declining trend as negative slope", () => {
    const records: OutcomeRecord[] = [
      decisionRec(0, T0 + 1000, "a"),
      decisionRec(1, T0 + 2000, "b"),
      decisionRec(2, T0 + 3000, "c"),
      decisionRec(3, T0 + 3_600_000 + 1000, "d"), // next hour: fewer
    ];
    const buckets = ratesPerHour(records);
    assert.equal(buckets.length, 2);
    assert.equal(buckets[0]!.decisions, 3);
    assert.equal(buckets[1]!.decisions, 1);
    assert.ok(rateTrend(buckets, (b) => b.decisions) < 0, "declining decisions → negative slope");
  });
});
