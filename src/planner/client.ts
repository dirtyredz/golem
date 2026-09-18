/**
 * The planner's LLM client and its tool set — the ONE place the Anthropic SDK is imported (ADR-009,
 * STRUCTURE.md). The whole benchmark rests on one fact enforced here in code, not in a prompt:
 *
 *   THE CLIENT IS CONSTRUCTED WITH EXACTLY THE SKILL-AUTHORING TOOL SET AND NOTHING ELSE.
 *
 * No web search, no web fetch, no code execution, no bash, no text editor, no filesystem, no
 * decompiler. A single lookup tool turns discovery into recall and invalidates every number the
 * probe produces (docs/GOTCHAS.md "Benchmark honesty"). `SKILL_AUTHORING_TOOLS` is the complete,
 * closed set; `test/planner-tools.test.ts` asserts it is exactly this and contains no
 * external-knowledge tool.
 *
 * The two tools are the planner's action vocabulary, both internal: pick an existing skill, or
 * author a new one. Neither reaches outside the process.
 */

import Anthropic from "@anthropic-ai/sdk";

/** Select an existing skill from the library by id and run it. */
const useSkillTool: Anthropic.Tool = {
  name: "use_skill",
  description:
    "Run an existing skill from the library toward the current goal. Prefer this when a listed " +
    "skill fits — reusing skills is how effort drops over time.",
  input_schema: {
    type: "object",
    properties: {
      skill_id: {
        type: "string",
        description: "The id of a skill from the provided library list.",
      },
      args: { type: "object", description: "Arguments for the skill (may be empty)." },
      goal: { type: "string", description: "The goal you are pursuing, in your own words." },
      rationale: { type: "string", description: "Why this skill, given what you observe." },
    },
    required: ["skill_id", "goal", "rationale"],
    additionalProperties: false,
  },
};

/** Author a new skill (JS against the adapter API) and run it. */
const authorSkillTool: Anthropic.Tool = {
  name: "author_skill",
  description:
    "Write a NEW skill as an ES module exporting { signature, run }. `run` is " +
    "async (world, ctx, args) => ({ status, detail }) written ONLY against the adapter API: " +
    "world.observe(), world.act({kind:...}), world.inspect(). Use opaque ids exactly as observed. " +
    "Never import anything. Check ctx.signal.aborted in loops. Use this only when no listed skill fits.",
  input_schema: {
    type: "object",
    properties: {
      id: { type: "string", description: "lowercase-with-dashes id, also the filename stem." },
      description: { type: "string", description: "What the skill does, in opaque terms." },
      args: {
        type: "array",
        description: "The skill's argument descriptors.",
        items: {
          type: "object",
          properties: {
            name: { type: "string" },
            description: { type: "string" },
          },
          required: ["name", "description"],
          additionalProperties: false,
        },
      },
      preconditions: { type: "string", description: "What must hold to run it (opaque)." },
      code: { type: "string", description: "The full ES module source." },
      goal: { type: "string", description: "The goal you are pursuing, in your own words." },
      rationale: { type: "string", description: "Why a new skill is needed here." },
    },
    required: ["id", "description", "args", "code", "goal", "rationale"],
    additionalProperties: false,
  },
};

/** The complete, closed tool set the planner is ever constructed with. */
export const SKILL_AUTHORING_TOOLS: readonly Anthropic.Tool[] = Object.freeze([
  useSkillTool,
  authorSkillTool,
]);

/** The names in the set, for the invariant test and for parsing tool calls. */
export const SKILL_AUTHORING_TOOL_NAMES: readonly string[] = Object.freeze(
  SKILL_AUTHORING_TOOLS.map((t) => t.name),
);

/**
 * Server-side / external-knowledge tool markers. If any tool the planner passes matches one of
 * these, the clean room is breached. Used by the invariant test and the runtime guard below.
 */
const EXTERNAL_TOOL_MARKERS = [
  "web_search",
  "web_fetch",
  "code_execution",
  "bash",
  "text_editor",
  "str_replace",
  "computer",
  "memory",
  "mcp",
  "fetch",
  "search",
  "browser",
  "file",
];

/** A minimal tool shape for the guards — permissive about optionality/null so any tool fits. */
interface ToolLike {
  readonly name?: string | null;
  readonly type?: string | null;
}

/** True if a tool would give the model knowledge or reach beyond the adapter and its own memory. */
export function isExternalKnowledgeTool(tool: ToolLike): boolean {
  const haystack = `${tool.type ?? ""} ${tool.name ?? ""}`.toLowerCase();
  return EXTERNAL_TOOL_MARKERS.some((marker) => haystack.includes(marker));
}

/** Throw if the tool set is not exactly the skill-authoring set — defence in depth at construction. */
export function assertCleanToolSet(tools: readonly ToolLike[]): void {
  for (const tool of tools) {
    if (isExternalKnowledgeTool(tool)) {
      throw new Error(`planner: forbidden external-knowledge tool "${tool.name ?? tool.type}"`);
    }
  }
  const names = tools.map((t) => t.name ?? "").sort();
  const expected = [...SKILL_AUTHORING_TOOL_NAMES].sort();
  if (names.length !== expected.length || names.some((n, i) => n !== expected[i])) {
    throw new Error(
      `planner: tool set is not exactly the skill-authoring set (${names.join(", ")})`,
    );
  }
}

export interface PlannerClient {
  readonly anthropic: Anthropic;
  readonly tools: readonly Anthropic.Tool[];
}

export interface PlannerClientOptions {
  /**
   * Workspace id for the `anthropic-workspace-id` header, needed when the API key is org-scoped
   * rather than workspace-scoped (the API 400s otherwise). Omit when the key is workspace-scoped.
   */
  readonly workspaceId?: string;
}

/** Construct the client with the clean tool set. Throws if the set were ever tampered with. */
export function createPlannerClient(
  apiKey: string,
  options: PlannerClientOptions = {},
): PlannerClient {
  assertCleanToolSet(SKILL_AUTHORING_TOOLS);
  const anthropic = new Anthropic({
    apiKey,
    ...(options.workspaceId
      ? { defaultHeaders: { "anthropic-workspace-id": options.workspaceId } }
      : {}),
  });
  return { anthropic, tools: SKILL_AUTHORING_TOOLS };
}
