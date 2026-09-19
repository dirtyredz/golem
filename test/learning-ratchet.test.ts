/**
 * The learning ratchet (P3): the four "done when" behaviours from docs/ROADMAP.md —
 *  (a) an injected bad mutation auto-reverts within one evaluation epoch,
 *  (b) a forced death-spiral (K net-negative respawns) triggers EXACTLY ONE rethink,
 *  (c) ratchet state persists and reloads across a simulated restart,
 *  (d) the no-progress detector raises rethink on a repeated-goal / repeated-author sequence and
 *      does NOT on a progressing one.
 * Plus unit checks on the pure pieces (fitness, versions, spiral, stuck).
 */

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";

import type { AdapterEvent } from "../src/adapter/index.js";
import { fitnessFromLives, fitnessFromRecords } from "../src/learning/fitness.js";
import { startLearningRatchet, type LearningRatchet } from "../src/learning/ratchet.js";
import type { RatchetStore } from "../src/learning/ratchet-store.js";
import { SpiralGuard } from "../src/learning/spiral.js";
import { StuckDetector } from "../src/learning/stuck.js";
import { VersionStore } from "../src/learning/versions.js";
import { openOutcomeLog, type OutcomeLog } from "../src/memory/outcome-log.js";
import type { DecisionPayload } from "../src/memory/outcome-log-types.js";
import { ReflexParamStore } from "../src/reflex/params.js";

const POS = { x: 0, y: 64, z: 0 };
const died = (tick: number): AdapterEvent => ({
  kind: "died",
  tick,
  position: POS,
  cause: null,
  source: { kind: "unattributed" },
  statsAtDeath: [],
});
const respawned = (tick: number): AdapterEvent => ({ kind: "respawned", tick, position: POS });

const nullStore = (): RatchetStore => ({ load: async () => null, save: async () => {} });
const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 15));

function decision(goal: string, authoredId?: string): DecisionPayload {
  return {
    trigger: "periodic",
    hard: false,
    model: "test",
    goal,
    rationale: "",
    skill: authoredId ? { mode: "authored", id: authoredId } : { mode: "selected", id: "s" },
    tokens: { input: 0, output: 0, cached: 0 },
    costUsd: 0,
  };
}

async function freshLog(): Promise<{ log: OutcomeLog; dir: string }> {
  const dir = await mkdtemp(join(tmpdir(), "golem-ratchet-"));
  return { log: await openOutcomeLog({ dataDir: dir, worldId: "w" }), dir };
}

describe("learning ratchet — pure pieces", () => {
  it("fitness pairs respawn→died lives from the log", () => {
    const f = fitnessFromLives([
      { spawnTick: 0, deathTick: 100, survivalTicks: 100 },
      { spawnTick: 120, deathTick: 140, survivalTicks: 20 },
    ]);
    assert.equal(f.deaths, 2);
    assert.equal(f.totalSurvivalTicks, 120);
    assert.equal(f.meanSurvivalTicks, 60);
  });

  it("VersionStore promotes and reverts a candidate, tracking pending + versions", () => {
    const v = new VersionStore("good");
    assert.equal(v.pending, false);
    v.setCandidate("bad");
    assert.equal(v.pending, true);
    assert.equal(v.candidate, "bad");
    assert.equal(v.candidateVersion, "c1");
    v.revert();
    assert.equal(v.candidate, "good");
    assert.equal(v.pending, false);
    v.setCandidate("better");
    v.promote();
    assert.equal(v.lastGood, "better");
    assert.equal(v.lastGoodVersion, "g1");
    assert.equal(v.pending, false);
  });

  it("SpiralGuard fires once at K consecutive net-negative lives", () => {
    const g = new SpiralGuard({ k: 3, netNegativeSurvivalTicks: 200 });
    assert.equal(g.recordLife(10), false);
    assert.equal(g.recordLife(10), false);
    assert.equal(g.recordLife(10), true, "fires at the 3rd");
    assert.equal(g.recordLife(10), false, "latched — does not refire");
    g.reset();
    assert.equal(g.recordLife(10), false);
  });

  it("SpiralGuard resets its streak on a positive life", () => {
    const g = new SpiralGuard({ k: 2, netNegativeSurvivalTicks: 200 });
    assert.equal(g.recordLife(10), false);
    assert.equal(g.recordLife(5000), false, "a long life resets the streak");
    assert.equal(g.recordLife(10), false);
    assert.equal(g.recordLife(10), true);
  });

  it("StuckDetector trips on repeated goal and on repeated authoring, once each", () => {
    const byGoal = new StuckDetector({ sameGoalRun: 3, reauthorCount: 99, reauthorWindow: 8 });
    assert.equal(byGoal.record(decision("g")), false);
    assert.equal(byGoal.record(decision("g")), false);
    assert.equal(byGoal.record(decision("g")), true);
    assert.equal(byGoal.record(decision("g")), false, "latched");

    const byAuthor = new StuckDetector({ sameGoalRun: 99, reauthorCount: 3, reauthorWindow: 8 });
    assert.equal(byAuthor.record(decision("a", "skill_x")), false);
    assert.equal(byAuthor.record(decision("b", "skill_x")), false);
    assert.equal(byAuthor.record(decision("c", "skill_x")), true, "3rd re-author of skill_x");
  });
});

describe("learning ratchet — integration", () => {
  let dirs: string[] = [];
  before(() => {
    dirs = [];
  });
  after(async () => {
    for (const d of dirs) await rm(d, { recursive: true, force: true });
  });

  it("(a) reverts an injected bad param mutation within one evaluation epoch", async () => {
    const { log, dir } = await freshLog();
    dirs.push(dir);
    const params = new ReflexParamStore();
    const ratchet = await startLearningRatchet({
      params,
      outcomeLog: log,
      store: nullStore(),
      epochRespawns: 2,
      spiral: { k: 99 }, // isolate regression from the spiral guard
      initialBaseline: { deaths: 1, totalSurvivalTicks: 1000, meanSurvivalTicks: 1000, lives: [] },
      log: () => {},
    });

    await ratchet.setParamCandidate({ fleeDistance: 3 });
    assert.equal(params.current.fleeDistance, 3, "candidate is live");

    // One epoch of short (worse-than-baseline) lives.
    ratchet.onEvent(respawned(0));
    ratchet.onEvent(died(50));
    ratchet.onEvent(respawned(60));
    ratchet.onEvent(died(100));
    await settle();

    assert.equal(params.current.fleeDistance, 12, "reverted to last-good default");
    assert.equal(ratchet.snapshot().paramPending, false);
    const reverts = log.ofKind("revert");
    assert.equal(reverts.length, 1);
    assert.equal(reverts[0]!.payload.trigger, "deaths_per_hour");
    assert.equal(reverts[0]!.payload.subject.kind, "param_set");
  });

  it("(b) a forced death-spiral triggers exactly one rethink", async () => {
    const { log, dir } = await freshLog();
    dirs.push(dir);
    let rethinks = 0;
    const ratchet = await startLearningRatchet({
      params: new ReflexParamStore(),
      outcomeLog: log,
      store: nullStore(),
      epochRespawns: 100, // keep the regression path out of this test
      spiral: { k: 3, netNegativeSurvivalTicks: 200 },
      onRethink: () => {
        rethinks += 1;
      },
      log: () => {},
    });

    // Five fast deaths — well past K=3.
    for (let i = 0; i < 5; i += 1) {
      ratchet.onEvent(respawned(i * 20));
      ratchet.onEvent(died(i * 20 + 10));
    }
    await settle();

    assert.equal(rethinks, 1, "the guard fires exactly once, not per death");
    // died/respawned are logged by the ratchet even without a planner.
    assert.equal(log.ofKind("died").length, 5);
    assert.equal(log.ofKind("respawned").length, 5);
  });

  it("(c) persists ratchet state and reloads it across a restart", async () => {
    const dir = await mkdtemp(join(tmpdir(), "golem-ratchet-"));
    dirs.push(dir);
    const opts = { dataDir: dir, worldId: "w" };

    const log1 = await openOutcomeLog(opts);
    const params1 = new ReflexParamStore();
    const ratchet1 = await startLearningRatchet({
      params: params1,
      outcomeLog: log1,
      dataDir: dir,
      worldId: "w",
      epochRespawns: 100,
      log: () => {},
    });
    await ratchet1.setParamCandidate({ avoidRadius: 10 });
    ratchet1.onEvent(respawned(0));
    ratchet1.onEvent(died(30));
    await ratchet1.persist();

    // A fresh process: new stores, same world directory.
    const log2 = await openOutcomeLog(opts);
    const params2 = new ReflexParamStore();
    const ratchet2 = await startLearningRatchet({
      params: params2,
      outcomeLog: log2,
      dataDir: dir,
      worldId: "w",
      epochRespawns: 100,
      log: () => {},
    });
    const snap = ratchet2.snapshot();
    assert.equal(snap.paramPending, true, "candidate survived the restart");
    assert.equal(snap.paramCandidateVersion, "c1");
    assert.equal(snap.deathsThisEpoch, 1, "epoch counter survived");
    assert.equal(params2.current.avoidRadius, 10, "the live config was restored to the candidate");
  });

  it("(d) the no-progress detector raises rethink on a rut but not on progress", async () => {
    const makeRatchet = async (): Promise<{ r: LearningRatchet; count: () => number }> => {
      const { log, dir } = await freshLog();
      dirs.push(dir);
      let n = 0;
      const r = await startLearningRatchet({
        params: new ReflexParamStore(),
        outcomeLog: log,
        store: nullStore(),
        stuck: { sameGoalRun: 6, reauthorCount: 3, reauthorWindow: 8 },
        onRethink: () => {
          n += 1;
        },
        log: () => {},
      });
      return { r, count: () => n };
    };

    // Progressing: the goal advances every decision — never trips.
    const progressing = await makeRatchet();
    for (let i = 0; i < 10; i += 1) progressing.r.noteDecision(decision(`goal_${i}`));
    assert.equal(progressing.count(), 0);

    // Stuck: the same goal repeated — trips once at the 6th, then latches.
    const stuck = await makeRatchet();
    for (let i = 0; i < 8; i += 1) stuck.r.noteDecision(decision("dig_here"));
    assert.equal(stuck.count(), 1);
  });
});

describe("fitnessFromRecords reads the outcome log", () => {
  it("summarises lives from appended died/respawned records", async () => {
    const { log, dir } = await freshLog();
    log.append("respawned", { position: POS }, 0);
    log.append(
      "died",
      { position: POS, cause: null, source: { kind: "unattributed" }, statsAtDeath: [] },
      200,
    );
    const f = fitnessFromRecords(log.all(), 0);
    assert.equal(f.deaths, 1);
    assert.equal(f.meanSurvivalTicks, 200);
    await rm(dir, { recursive: true, force: true });
  });
});
