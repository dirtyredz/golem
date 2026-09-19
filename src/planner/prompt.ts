/**
 * Bounded-context prompt assembly — a PURE function of (snapshot, goal, retrieved, signatures) to a
 * prompt of FIXED shape (ADR-006, docs/GOTCHAS.md "Cost bombs"). This is the single most important
 * cost property of the project: every input is capped here, so the assembled prompt is ~constant
 * size no matter how long George has been alive. There is no run history parameter and no way to
 * append one — the world is re-observed each call, lessons are pulled top-K, failures are the last
 * few. `test/planner-prompt.test.ts` feeds it ever-growing inputs and asserts the output does not
 * grow.
 *
 * It must stay pure and must not erode into stateful accretion (STRUCTURE.md structural debt).
 *
 * The prompt carries only opaque ids and the agent's own words. It names no game, states no
 * mechanic — the frame is controls + objective + drives (ADR-012), nothing more.
 */

import type { Snapshot } from "../adapter/index.js";
import type { LessonRecord } from "../memory/lessons.js";
import { retrieveLessons } from "../memory/retrieval.js";
import { signatureLine, type SkillSignature } from "../skills/signature.js";
import type { DecisionTrigger } from "../memory/outcome-log.js";

/** Fixed caps — the whole point of the module. */
export const CAPS = Object.freeze({
  entities: 12,
  blockTypes: 12,
  inventory: 16,
  failures: 5,
  lessons: 5,
  signatures: 40,
  /** Max characters for any single opaque free-text field, so one huge string can't blow the budget. */
  field: 400,
});

/** The static frame: controls + objective + drives. No game knowledge (ADR-012). Cached prefix. */
export const FRAME = `You are an agent learning an unknown world from scratch. You perceive it only through opaque ids
(entity_N, block_N, item_N, stat_N) and you act only through a fixed set of controls. Nothing tells
you what anything means; you must infer it from what you observe and what has happened.

Your standing objective: survive and expand what you can do. You are driven by curiosity (seek novel
entities, blocks, items, and state changes) and by progress-per-effort (prefer setting something up
once over repeating the same action; repetition yields nothing). A reflex layer already handles
millisecond survival (fleeing damage, avoiding and engaging threats) beneath you — do not plan those.

You decide the next goal and how to pursue it. Reusable behaviours are "skills": small programs that
call the controls. On each turn you must call exactly one tool:
- use_skill: run a library skill (prefer this whenever one fits — reuse is how effort falls).
- author_skill: write a new skill, only when none fits.

You have no other tools. There is no search, no lookup, no outside knowledge — only what you observe
now and what you have learned. Reason from the observation below.`;

export interface SystemBlock {
  readonly text: string;
  /** Whether this block is part of the cached, stable prefix. */
  readonly cache: boolean;
}

export interface AssembledPrompt {
  readonly system: readonly SystemBlock[];
  readonly user: string;
}

export interface PromptInput {
  readonly trigger: DecisionTrigger;
  readonly snapshot: Snapshot;
  readonly goal: string | null;
  /** Opaque notes from recent failures; only the last few are used. */
  readonly recentFailures: readonly string[];
  /** Candidate lessons; the function retrieves the top-K for the goal. */
  readonly lessons: readonly LessonRecord[];
  /** Every known skill signature; a stable capped subset goes in the cached block. */
  readonly signatures: readonly SkillSignature[];
}

function clip(text: string): string {
  return text.length <= CAPS.field ? text : `${text.slice(0, CAPS.field)}…`;
}

function round(n: number): number {
  return Math.round(n * 10) / 10;
}

/** Stable, capped signature block for the cached prefix — sorted by id so the cache holds. */
function signaturesBlock(signatures: readonly SkillSignature[]): string {
  const lines = [...signatures]
    .sort((a, b) => a.id.localeCompare(b.id))
    .slice(0, CAPS.signatures)
    .map((s) => `- ${signatureLine(s)}`);
  return lines.length === 0
    ? "Skill library: (empty — you must author the first skill)."
    : `Skill library (${lines.length}):\n${lines.join("\n")}`;
}

/** A bounded, opaque summary of the live snapshot. */
export function summariseSnapshot(snapshot: Snapshot): string {
  const { self } = snapshot;
  const stats = self.stats
    .map((s) => `${s.id}=${s.value}${s.max !== undefined ? `/${s.max}` : ""}`)
    .join(" ");
  const lines: string[] = [];
  lines.push(
    `self: pos(${round(self.position.x)},${round(self.position.y)},${round(self.position.z)}) ` +
      `${stats || "(no stats)"}${self.held ? ` held=${self.held.item}×${self.held.count}` : ""}` +
      `${self.light !== undefined ? ` light=${self.light}` : ""}`,
  );
  if (snapshot.hud.dayPhase !== undefined) lines.push(`dayPhase=${round(snapshot.hud.dayPhase)}`);

  const entities = snapshot.entities.slice(0, CAPS.entities).map((e) => {
    const r = e.relative;
    return `${e.type}@(${round(r.x)},${round(r.y)},${round(r.z)})`;
  });
  lines.push(
    `entities(${snapshot.entities.length}${snapshot.bounds.entitiesTruncated ? "+" : ""}): ${
      entities.join(" ") || "none"
    }`,
  );

  const counts = new Map<string, number>();
  for (const b of snapshot.blocks) counts.set(b.type, (counts.get(b.type) ?? 0) + 1);
  const blockTypes = [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, CAPS.blockTypes)
    .map(([type, n]) => `${type}×${n}`);
  lines.push(
    `block types(${counts.size}${snapshot.bounds.blocksTruncated ? "+" : ""}): ${
      blockTypes.join(" ") || "none"
    }`,
  );

  const inv = snapshot.inventory.slots
    .slice(0, CAPS.inventory)
    .map((s) => `${s.stack.item}×${s.stack.count}`);
  lines.push(`inventory: ${inv.join(" ") || "empty"}`);
  return lines.join("\n");
}

/**
 * The stable, cacheable system prefix: the fixed frame plus the sorted-and-capped skill signatures.
 * This is the prompt's only cached region (it changes only when a skill is authored), shared by
 * `assemblePrompt` and `assembleRepairPrompt` so the two cannot drift.
 */
export function cachedSystemBlocks(signatures: readonly SkillSignature[]): SystemBlock[] {
  return [
    { text: FRAME, cache: true },
    { text: signaturesBlock(signatures), cache: true },
  ];
}

/** Assemble the prompt. Deterministic and bounded in every dimension. */
export function assemblePrompt(input: PromptInput): AssembledPrompt {
  const system = cachedSystemBlocks(input.signatures);

  const goal = input.goal ? clip(input.goal) : "(none yet — choose one)";
  const failures = input.recentFailures
    .slice(-CAPS.failures)
    .map((f) => `- ${clip(f)}`)
    .join("\n");
  const lessons = retrieveLessons(input.goal ?? "", input.lessons, CAPS.lessons)
    .map((l) => `- ${clip(l.text)} (confidence ${round(l.confidence)})`)
    .join("\n");

  // On a `rethink` (raised by the learning ratchet after a death spiral or a no-progress rut), the
  // recent approach was failing — force a genuinely different goal or method, not the same one again.
  const rethink =
    input.trigger === "rethink"
      ? "\nYou are stuck: recent attempts made no progress or kept getting you killed. Do NOT repeat " +
        "the last goal or approach — choose a materially different one.\n"
      : "";

  const user =
    `Trigger: ${input.trigger}\n` +
    rethink +
    `Current goal: ${goal}\n` +
    `Recent failures:\n${failures || "- none"}\n\n` +
    `Relevant lessons:\n${lessons || "- none yet"}\n\n` +
    `Observation:\n${summariseSnapshot(input.snapshot)}\n\n` +
    `Decide the next goal and call exactly one tool (use_skill or author_skill).`;

  return { system, user };
}

/** Max characters of a failed skill's source fed back to the repair call — bounded per call. */
export const REPAIR_CODE_CAP = 2_000;

export interface RepairPromptInput {
  readonly signatures: readonly SkillSignature[];
  readonly skillId: string;
  readonly goal: string | null;
  readonly previousCode: string | null;
  readonly failureReason: string;
  readonly snapshot: Snapshot | null;
}

/** The bounded prompt for one Voyager repair attempt. Pure, like `assemblePrompt`. */
export function assembleRepairPrompt(input: RepairPromptInput): AssembledPrompt {
  const system = cachedSystemBlocks(input.signatures);
  const code = input.previousCode
    ? input.previousCode.slice(0, REPAIR_CODE_CAP) +
      (input.previousCode.length > REPAIR_CODE_CAP ? "\n// …truncated" : "")
    : "(source unavailable)";
  const observation = input.snapshot ? summariseSnapshot(input.snapshot) : "(no snapshot)";
  const user =
    `A skill you authored just failed. Fix it and call author_skill with the SAME id "${input.skillId}".\n` +
    `Goal: ${input.goal ? clip(input.goal) : "(unstated)"}\n` +
    `Failure: ${clip(input.failureReason)}\n\n` +
    `Previous source:\n${code}\n\n` +
    `Fresh observation:\n${observation}\n\n` +
    `Return corrected full ES module source via author_skill.`;
  return { system, user };
}
