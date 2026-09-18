/**
 * The stub ground-truth table for the sample data: opaque id → real key. This is the ONLY file
 * under `src/dashboard/` that spells real game names, and it exists solely to back the stub
 * `GroundTruthView` (the privileged reverse view, ADR-016 fork 4). The sample log itself carries
 * opaque ids only, exactly as the real log will.
 */

import type { StubLabelRow } from "../groundtruth/stub-groundtruth.js";

export const SAMPLE_WORLD_ID = "sample-world";

export const SAMPLE_LABELS: readonly StubLabelRow[] = [
  { id: "entity_7", real: "creeper" },
  { id: "entity_23", real: "zombie" },
  { id: "entity_41", real: "cow" },
  { id: "block_142", real: "lava" },
  { id: "block_88", real: "oak_log" },
  { id: "block_19", real: "stone" },
  { id: "block_305", real: "crafting_table" },
  { id: "item_12", real: "oak_log" },
  { id: "item_77", real: "oak_planks" },
  { id: "item_31", real: "cobblestone" },
  { id: "item_204", real: "wooden_pickaxe" },
  { id: "item_9", real: "beef" },
  { id: "stat_3", real: "health" },
  { id: "stat_11", real: "food" },
  { id: "stat_27", real: "oxygen" },
  { id: "cause_5", real: "explosion" },
  { id: "cause_2", real: "lava" },
  { id: "cause_8", real: "mob" },
  { id: "signal_14", real: "creeper_primed_hiss" },
];
