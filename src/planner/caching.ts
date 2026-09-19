/**
 * Prompt-caching helper — the ONE place the cached-prefix breakpoint is translated to the Anthropic
 * wire shape (ROADMAP P4 cost hardening). Extracted so `decide` and `repairSkill` in `planner.ts`
 * share exactly one implementation instead of the two copies the P2 review flagged as drift risk
 * (STRUCTURE.md structural debt).
 *
 * ## Why caching was effectively off (the observed bug), and what actually governs it
 *
 * The mechanism here is correct: caching is a PREFIX match over `tools → system → messages`, so
 * marking the LAST stable system block caches everything before it (the tool set + the frame + the
 * skill-signature block). The reason a live run showed `cached: 56` of ~1772 input tokens is NOT a
 * misplaced breakpoint — it is the model's **minimum cacheable prefix**. Anthropic silently declines
 * to cache a prefix shorter than a per-model floor (no error, `cache_creation_input_tokens: 0`), and
 * that floor is **4096 tokens for Claude Haiku 4.5** — the default `PLANNER_MODEL` (ADR-023). golem's
 * bounded prompt is ~1.7K tokens by design (ADR-006), far below 4096, so on Haiku the marker is a
 * no-op. The frame WILL cache on models with a lower floor (Claude Sonnet 5 = 1024, Claude Opus 5 =
 * 512). See `docs/GOTCHAS.md` "Cost bombs" and ADR-028. The breakpoint is still placed correctly here
 * so caching engages automatically the moment the model or prompt size clears the floor.
 */

import type Anthropic from "@anthropic-ai/sdk";

import type { SystemBlock } from "./prompt.js";

/**
 * Translate the assembled system blocks to Anthropic `system` params, marking the LAST cacheable block
 * with an ephemeral `cache_control` breakpoint so the whole stable prefix (tools + system up to that
 * block) is cached. Returns plain text params (no breakpoint) when nothing is marked cacheable.
 */
export function toCachedSystemParam(system: readonly SystemBlock[]): Anthropic.TextBlockParam[] {
  const cachedIndex = system.reduce((last, block, i) => (block.cache ? i : last), -1);
  return system.map((block, i) => ({
    type: "text",
    text: block.text,
    ...(i === cachedIndex ? { cache_control: { type: "ephemeral" as const } } : {}),
  }));
}
