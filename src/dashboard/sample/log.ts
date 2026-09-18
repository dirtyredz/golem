/**
 * A hand-written outcome-log excerpt in the documented shape (ARCHITECTURE §8b), opaque ids only.
 * Tells one short story: George chops wood, crafts, meets `entity_7`, dies to it, learns, and the
 * ratchet reverts a bad skill version. Every record kind appears at least once.
 */

import type { LogRecord } from "../model/envelope.js";

const T0 = Date.parse("2026-09-18T14:00:00.000Z");

/** Ticks run at 20/s; wall clock is derived so the two stay consistent. */
function at(tick: number): { tick: number; wallClock: string } {
  return { tick, wallClock: new Date(T0 + tick * 50).toISOString() };
}

const records: Omit<LogRecord, "seq">[] = [
  {
    ...at(120),
    kind: "decision",
    payload: {
      trigger: "periodic",
      model: "claude-haiku",
      goal: "gather item_12 from the tall block_88 nearby",
      rationale:
        "Nothing is chasing me and stat_11 is full. block_88 breaks by hand and yields item_12; I have none, and every pattern I have seen needs it.",
      skill: { mode: "selected", id: "gather_block@2" },
      tokens: { input: 3120, output: 210, cached: 2600 },
      costUsd: 0.0021,
    },
  },
  {
    ...at(125),
    kind: "skill_run",
    payload: {
      skillId: "gather_block@2",
      args: { block: "block_88", count: 4 },
      outcome: "done",
      retries: 0,
      durationMs: 18400,
    },
  },
  {
    ...at(500),
    kind: "decision",
    payload: {
      trigger: "goal_reached",
      model: "claude-haiku",
      goal: "combine item_12 into item_77, then into block_305",
      rationale:
        "teaching showed a pattern item_12 -> item_77 and item_77 x4 -> block_305. block_305 is a surface I can `combine` on, which unlocks bigger patterns.",
      skill: { mode: "authored", id: "craft_surface@1" },
      tokens: { input: 4010, output: 640, cached: 2600 },
      costUsd: 0.0048,
    },
  },
  {
    ...at(506),
    kind: "skill_run",
    payload: {
      skillId: "craft_surface@1",
      args: { via: "item_77" },
      outcome: "failed",
      reason: "blocked",
      retries: 2,
      durationMs: 3100,
    },
  },
  {
    ...at(590),
    kind: "decision",
    payload: {
      trigger: "goal_failed",
      model: "claude-haiku",
      goal: "repair craft_surface: place block_305 before combining on it",
      rationale:
        "`combine` on block_305 was blocked. The block was still an item in my hand; the surface must be placed in the world first.",
      skill: { mode: "authored", id: "craft_surface@2" },
      tokens: { input: 4420, output: 720, cached: 2600 },
      costUsd: 0.0055,
    },
  },
  {
    ...at(600),
    kind: "skill_run",
    payload: {
      skillId: "craft_surface@2",
      args: { via: "item_77" },
      outcome: "done",
      retries: 0,
      durationMs: 4200,
    },
  },
  {
    ...at(1400),
    kind: "died",
    payload: {
      kind: "died",
      tick: 1400,
      position: { x: 12, y: 64, z: -8 },
      cause: "cause_5",
      source: { kind: "entity", handle: "e3", type: "entity_7" },
      statsAtDeath: [
        { id: "stat_3", value: 0, max: 20 },
        { id: "stat_11", value: 14, max: 20 },
        { id: "stat_27", value: 300, max: 300 },
      ],
    },
  },
  {
    ...at(1460),
    kind: "respawned",
    payload: { kind: "respawned", tick: 1460, position: { x: 0, y: 65, z: 0 } },
  },
  {
    ...at(1470),
    kind: "decision",
    payload: {
      trigger: "novel",
      model: "claude-haiku",
      goal: "keep distance from entity_7; return to the block_305 site",
      rationale:
        "I died at tick 1400. entity_7 approached silently, signal_14 played, then stat_3 went from 12 to 0 in one hit (cause_5). entity_7 is the thing that explodes. Retreat the moment signal_14 is heard.",
      skill: { mode: "authored", id: "avoid_entity@1" },
      tokens: { input: 5100, output: 880, cached: 2600 },
      costUsd: 0.0066,
    },
  },
  {
    ...at(1475),
    kind: "lesson",
    payload: {
      lessonId: "L-0007",
      text: "entity_7 explodes after signal_14; stat_3 reaching 0 ends the body (cause_5).",
      sourceWindow: { fromSeq: 7, toSeq: 9 },
      confidence: 0.7,
    },
  },
  {
    ...at(2200),
    kind: "died",
    payload: {
      kind: "died",
      tick: 2200,
      position: { x: 40, y: 12, z: 31 },
      cause: "cause_2",
      source: { kind: "block", pos: { x: 40, y: 11, z: 31 }, type: "block_142" },
      statsAtDeath: [
        { id: "stat_3", value: 0, max: 20 },
        { id: "stat_11", value: 9, max: 20 },
        { id: "stat_27", value: 300, max: 300 },
      ],
    },
  },
  {
    ...at(2260),
    kind: "respawned",
    payload: { kind: "respawned", tick: 2260, position: { x: 0, y: 65, z: 0 } },
  },
  {
    ...at(2270),
    kind: "lesson",
    payload: {
      lessonId: "L-0008",
      text: "block_142 damages stat_3 fast on contact (cause_2); treat it as impassable.",
      sourceWindow: { fromSeq: 11, toSeq: 12 },
      confidence: 0.85,
    },
  },
  {
    ...at(2280),
    kind: "revert",
    payload: {
      subject: { kind: "skill", id: "descend_dig" },
      fromVersion: "3",
      toVersion: "2",
      trigger: "deaths_per_hour",
      fitnessBefore: 0.42,
      fitnessAfter: 0.31,
    },
  },
  {
    ...at(2300),
    kind: "discovery",
    payload: {
      category: "hazards",
      discovered: 2,
      total: 9,
      firstDiscoveryTick: 1475,
      deathsToDiscover: 2,
    },
  },
  {
    ...at(2300),
    kind: "discovery",
    payload: {
      category: "patterns",
      discovered: 3,
      total: 40,
      firstDiscoveryTick: 500,
      deathsToDiscover: null,
    },
  },
  {
    ...at(2300),
    kind: "discovery",
    payload: {
      category: "creatures",
      discovered: 1,
      total: 12,
      firstDiscoveryTick: 1470,
      deathsToDiscover: 1,
    },
  },
  {
    ...at(2400),
    kind: "throughput",
    payload: {
      epoch: 1,
      progressPerEffort: 0.18,
      terms: {
        progress: 3,
        novelty: 0.9,
        timeMs: 120000,
        effort: { wallMs: 120000, costUsd: 0.019, actions: 61 },
      },
    },
  },
  {
    ...at(3600),
    kind: "throughput",
    payload: {
      epoch: 2,
      progressPerEffort: 0.27,
      terms: {
        progress: 5,
        novelty: 0.8,
        timeMs: 60000,
        effort: { wallMs: 60000, costUsd: 0.012, actions: 44 },
      },
    },
  },
  {
    ...at(3650),
    kind: "decision",
    payload: {
      trigger: "periodic",
      model: "claude-haiku",
      goal: "break block_19 with item_204 to gather item_31",
      rationale:
        "block_19 would not break by hand. item_204 came from a pattern on block_305 and its inspect attrs suggest it is for breaking. Try it on block_19.",
      skill: { mode: "selected", id: "gather_block@2" },
      tokens: { input: 5400, output: 300, cached: 2600 },
      costUsd: 0.0031,
    },
  },
];

/** Sequenced, ascending — the snapshot `GET /api/log` returns. */
export const SAMPLE_LOG: readonly LogRecord[] = records.map(
  (record, index) => ({ seq: index + 1, ...record }) as LogRecord,
);

/**
 * Records the sample source appends live, one every few seconds after the snapshot, so the
 * stream visibly moves. Cycled forever with fresh `seq`/`tick`/`wallClock`.
 */
export const SAMPLE_LIVE_SCRIPT: readonly Omit<LogRecord, "seq" | "tick" | "wallClock">[] = [
  {
    kind: "skill_run",
    payload: {
      skillId: "gather_block@2",
      args: { block: "block_19", count: 8, tool: "item_204" },
      outcome: "done",
      retries: 1,
      durationMs: 22000,
    },
  },
  {
    kind: "decision",
    payload: {
      trigger: "goal_reached",
      model: "claude-haiku",
      goal: "find item_9; stat_11 is dropping",
      rationale:
        "stat_11 fell from 20 to 6 over the last two goals. entity_41 was near the block_88 site earlier and did not react to me; attack it and see what it yields.",
      skill: { mode: "selected", id: "hunt_passive@1" },
      tokens: { input: 5600, output: 260, cached: 2600 },
      costUsd: 0.0029,
    },
  },
  {
    kind: "skill_run",
    payload: {
      skillId: "hunt_passive@1",
      args: { target: "entity_41" },
      outcome: "done",
      retries: 0,
      durationMs: 9100,
    },
  },
  {
    kind: "lesson",
    payload: {
      lessonId: "L-0009",
      text: "entity_41 yields item_9; item_9 restores stat_11.",
      sourceWindow: { fromSeq: 21, toSeq: 23 },
      confidence: 0.6,
    },
  },
];
