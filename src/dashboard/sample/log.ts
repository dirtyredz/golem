/**
 * A hand-written outcome-log excerpt in the documented shape (ARCHITECTURE §8b), opaque ids only.
 * Tells one short story: George chops wood, crafts, explores, meets `entity_7`, dies to it, learns,
 * digs into `block_142`, dies again, and the ratchet reverts the digging skill. Every record kind
 * appears at least once; the probe's `discovery` snapshots and the optimizer's `throughput` epochs
 * land at a regular cadence so the Stats charts have a series to draw, not a single point.
 */

import type { LogRecord } from "../model/envelope.js";
import { at } from "./clock.js";

type Draft = Omit<LogRecord, "seq">;

/** One probe snapshot: the same four categories every time, so the timeline lines up. */
function probeSnapshot(
  tick: number,
  rows: readonly {
    readonly category: string;
    readonly discovered: number;
    readonly total: number;
    readonly firstDiscoveryTick: number | null;
    readonly deathsToDiscover: number | null;
  }[],
): Draft[] {
  return rows.map((payload) => ({ ...at(tick), kind: "discovery", payload }));
}

const records: Draft[] = [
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
  ...probeSnapshot(640, [
    {
      category: "hazards",
      discovered: 0,
      total: 9,
      firstDiscoveryTick: null,
      deathsToDiscover: null,
    },
    {
      category: "patterns",
      discovered: 2,
      total: 40,
      firstDiscoveryTick: 500,
      deathsToDiscover: null,
    },
    {
      category: "creatures",
      discovered: 0,
      total: 12,
      firstDiscoveryTick: null,
      deathsToDiscover: null,
    },
    {
      category: "materials",
      discovered: 2,
      total: 30,
      firstDiscoveryTick: 125,
      deathsToDiscover: null,
    },
  ]),
  {
    ...at(800),
    kind: "decision",
    payload: {
      trigger: "periodic",
      model: "claude-haiku",
      goal: "gather more item_12; keep a stock for patterns",
      rationale:
        "Every pattern so far consumed item_12 or item_77. Four block_88 stand where I started; take them while nothing is near.",
      skill: { mode: "selected", id: "gather_block@2" },
      tokens: { input: 3380, output: 190, cached: 2600 },
      costUsd: 0.0024,
    },
  },
  {
    ...at(805),
    kind: "skill_run",
    payload: {
      skillId: "gather_block@2",
      args: { block: "block_88", count: 6 },
      outcome: "done",
      retries: 0,
      durationMs: 24100,
    },
  },
  {
    ...at(1000),
    kind: "decision",
    payload: {
      trigger: "goal_reached",
      model: "claude-haiku",
      goal: "walk toward the dark side of the hill and look for blocks I have not seen",
      rationale:
        "Everything within reach is block_88, block_19, or ground. New blocks mean new patterns; the light is fading on one side and I have not been there.",
      skill: { mode: "authored", id: "explore_dir@1" },
      tokens: { input: 4120, output: 560, cached: 2600 },
      costUsd: 0.0037,
    },
  },
  {
    ...at(1010),
    kind: "skill_run",
    payload: {
      skillId: "explore_dir@1",
      args: { heading: "dark", steps: 40 },
      outcome: "done",
      retries: 0,
      durationMs: 15200,
    },
  },
  {
    ...at(1200),
    kind: "throughput",
    payload: {
      epoch: 0,
      progressPerEffort: 0.09,
      terms: {
        progress: 2,
        novelty: 1,
        timeMs: 60000,
        effort: { wallMs: 60000, costUsd: 0.0185, actions: 38 },
      },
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
      sourceWindow: { fromSeq: 16, toSeq: 18 },
      confidence: 0.7,
    },
  },
  ...probeSnapshot(1500, [
    { category: "hazards", discovered: 1, total: 9, firstDiscoveryTick: 1475, deathsToDiscover: 1 },
    {
      category: "patterns",
      discovered: 2,
      total: 40,
      firstDiscoveryTick: 500,
      deathsToDiscover: null,
    },
    {
      category: "creatures",
      discovered: 1,
      total: 12,
      firstDiscoveryTick: 1470,
      deathsToDiscover: 1,
    },
    {
      category: "materials",
      discovered: 2,
      total: 30,
      firstDiscoveryTick: 125,
      deathsToDiscover: null,
    },
  ]),
  {
    ...at(1600),
    kind: "decision",
    payload: {
      trigger: "periodic",
      model: "claude-haiku",
      goal: "go back to block_305 by the bright side, away from where entity_7 was",
      rationale:
        "The surface is where patterns happen. Last time I crossed the dark side I met entity_7; the bright side is longer but I saw nothing move there.",
      skill: { mode: "selected", id: "avoid_entity@1" },
      tokens: { input: 4480, output: 240, cached: 2600 },
      costUsd: 0.0028,
    },
  },
  {
    ...at(1605),
    kind: "skill_run",
    payload: {
      skillId: "avoid_entity@1",
      args: { avoid: "entity_7", goal: "block_305" },
      outcome: "done",
      retries: 0,
      durationMs: 11800,
    },
  },
  {
    ...at(1900),
    kind: "decision",
    payload: {
      trigger: "goal_reached",
      model: "claude-haiku",
      goal: "dig straight down through block_19 to find blocks I have not seen",
      rationale:
        "The surface is all block_88 and block_19. Below has to be different, and item_204 breaks block_19 now. Dig a column and inspect what shows up.",
      skill: { mode: "authored", id: "descend_dig@3" },
      tokens: { input: 4610, output: 690, cached: 2600 },
      costUsd: 0.0041,
    },
  },
  {
    ...at(1905),
    kind: "skill_run",
    payload: {
      skillId: "descend_dig@3",
      args: { depth: 40, tool: "item_204" },
      outcome: "failed",
      reason: "interrupted",
      retries: 0,
      durationMs: 14300,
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
      sourceWindow: { fromSeq: 28, toSeq: 29 },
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
  ...probeSnapshot(2300, [
    { category: "hazards", discovered: 2, total: 9, firstDiscoveryTick: 1475, deathsToDiscover: 2 },
    {
      category: "patterns",
      discovered: 3,
      total: 40,
      firstDiscoveryTick: 500,
      deathsToDiscover: null,
    },
    {
      category: "creatures",
      discovered: 1,
      total: 12,
      firstDiscoveryTick: 1470,
      deathsToDiscover: 1,
    },
    {
      category: "materials",
      discovered: 3,
      total: 30,
      firstDiscoveryTick: 125,
      deathsToDiscover: null,
    },
  ]),
  {
    ...at(2400),
    kind: "throughput",
    payload: {
      epoch: 1,
      progressPerEffort: 0.18,
      terms: {
        progress: 3,
        novelty: 0.9,
        timeMs: 60000,
        effort: { wallMs: 60000, costUsd: 0.0135, actions: 61 },
      },
    },
  },
  {
    ...at(2500),
    kind: "decision",
    payload: {
      trigger: "periodic",
      model: "claude-haiku",
      goal: "rebuild stock: item_12 first, then item_31 from block_19 with item_204",
      rationale:
        "Both bodies dropped what they carried. item_204 survived in the slot list. Wood first because the patterns start there; item_31 because block_19 is everywhere.",
      skill: { mode: "selected", id: "gather_block@2" },
      tokens: { input: 3960, output: 230, cached: 2600 },
      costUsd: 0.0026,
    },
  },
  {
    ...at(2510),
    kind: "skill_run",
    payload: {
      skillId: "gather_block@2",
      args: { block: "block_88", count: 4 },
      outcome: "done",
      retries: 0,
      durationMs: 19600,
    },
  },
  {
    ...at(3000),
    kind: "decision",
    payload: {
      trigger: "goal_reached",
      model: "claude-haiku",
      goal: "combine item_31 on block_305 into a harder breaking tool",
      rationale:
        "item_204's attrs say it breaks slowly and wears out. item_31 is harder than item_77 by its attrs; the same tool-shaped pattern with item_31 should break more.",
      skill: { mode: "authored", id: "craft_tool@1" },
      tokens: { input: 4870, output: 710, cached: 2600 },
      costUsd: 0.0052,
    },
  },
  {
    ...at(3005),
    kind: "skill_run",
    payload: {
      skillId: "craft_tool@1",
      args: { head: "item_31", on: "block_305" },
      outcome: "failed",
      reason: "nothing_happened",
      retries: 1,
      durationMs: 2600,
    },
  },
  {
    ...at(3100),
    kind: "decision",
    payload: {
      trigger: "goal_failed",
      model: "claude-haiku",
      goal: "repair craft_tool: the pattern needs item_77 for the handle, not only item_31",
      rationale:
        "Laying only item_31 on block_305 did nothing. item_204 was made from item_77 and the handle shape was item_77 too; the head changes, the handle does not.",
      skill: { mode: "authored", id: "craft_tool@2" },
      tokens: { input: 5030, output: 680, cached: 2600 },
      costUsd: 0.0049,
    },
  },
  {
    ...at(3110),
    kind: "skill_run",
    payload: {
      skillId: "craft_tool@2",
      args: { head: "item_31", handle: "item_77", on: "block_305" },
      outcome: "done",
      retries: 0,
      durationMs: 3900,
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
        effort: { wallMs: 60000, costUsd: 0.0127, actions: 44 },
      },
    },
  },
  ...probeSnapshot(3620, [
    { category: "hazards", discovered: 2, total: 9, firstDiscoveryTick: 1475, deathsToDiscover: 2 },
    {
      category: "patterns",
      discovered: 5,
      total: 40,
      firstDiscoveryTick: 500,
      deathsToDiscover: null,
    },
    {
      category: "creatures",
      discovered: 1,
      total: 12,
      firstDiscoveryTick: 1470,
      deathsToDiscover: 1,
    },
    {
      category: "materials",
      discovered: 5,
      total: 30,
      firstDiscoveryTick: 125,
      deathsToDiscover: null,
    },
  ]),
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
      sourceWindow: { fromSeq: 49, toSeq: 51 },
      confidence: 0.6,
    },
  },
];
