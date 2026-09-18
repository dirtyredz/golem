/**
 * THE BENCHMARK INVARIANT (docs/GOTCHAS.md "Benchmark honesty", ADR-009/ADR-022).
 *
 * The planner's LLM client is constructed with EXACTLY the skill-authoring tool set and nothing
 * else — no web search, fetch, filesystem, shell, code execution, or decompiler. A single lookup
 * tool turns discovery into recall and invalidates every number the probe produces. This test
 * asserts the static set AND the tool list the planner actually sends on a real decision call.
 */

import assert from "node:assert/strict";
import type Anthropic from "@anthropic-ai/sdk";
import { describe, it } from "node:test";

import type { Snapshot } from "../src/adapter/index.js";
import {
  assertCleanToolSet,
  isExternalKnowledgeTool,
  SKILL_AUTHORING_TOOL_NAMES,
  SKILL_AUTHORING_TOOLS,
} from "../src/planner/client.js";
import { Planner, type MessagesApi } from "../src/planner/planner.js";

function emptySnapshot(): Snapshot {
  return {
    tick: 1,
    capturedAt: 0,
    self: {
      position: { x: 0, y: 64, z: 0 },
      orientation: { yaw: 0, pitch: 0 },
      velocity: { x: 0, y: 0, z: 0 },
      stats: [],
      attrs: [],
      held: null,
      equipment: [],
    },
    entities: [],
    blocks: [],
    inventory: { capacity: 36, slots: [], activeSlot: 0 },
    hud: { effects: [], container: null, combine: null },
    teaching: [],
    bounds: {
      volume: { halfX: 1, halfY: 1, halfZ: 1 },
      maxEntities: 1,
      maxBlocks: 1,
      entitiesTruncated: false,
      blocksTruncated: false,
    },
  };
}

describe("planner clean-room tool set (benchmark invariant)", () => {
  it("is exactly the two skill-authoring tools, and nothing external", () => {
    assert.deepEqual([...SKILL_AUTHORING_TOOL_NAMES].sort(), ["author_skill", "use_skill"]);
    for (const tool of SKILL_AUTHORING_TOOLS) {
      assert.equal(isExternalKnowledgeTool(tool), false, `${tool.name} must not be external`);
      // A skill-authoring tool is a custom tool with an input_schema, never a server tool `type`.
      assert.ok("input_schema" in tool, `${tool.name} must be a custom tool`);
      assert.equal(
        (tool as { type?: unknown }).type,
        undefined,
        `${tool.name} must carry no server-tool type`,
      );
    }
    assert.doesNotThrow(() => assertCleanToolSet(SKILL_AUTHORING_TOOLS));
  });

  it("rejects any external-knowledge tool", () => {
    for (const name of [
      "web_search",
      "web_fetch",
      "code_execution",
      "bash",
      "str_replace_editor",
    ]) {
      assert.equal(isExternalKnowledgeTool({ type: `${name}_20260209`, name }), true, name);
    }
    assert.throws(() => assertCleanToolSet([...SKILL_AUTHORING_TOOLS, { name: "web_search" }]));
    assert.throws(() => assertCleanToolSet([SKILL_AUTHORING_TOOLS[0]!])); // wrong count
  });

  it("the planner sends EXACTLY the skill-authoring set on a real decide() call", async () => {
    let sentTools: readonly { name?: string | null; type?: string | null }[] = [];
    const messages: MessagesApi = {
      create(body: Anthropic.MessageCreateParamsNonStreaming) {
        sentTools = (body.tools ?? []) as { name?: string | null }[];
        const message = {
          content: [
            {
              type: "tool_use",
              name: "use_skill",
              id: "t1",
              input: { skill_id: "wander", goal: "g", rationale: "r" },
            },
          ],
          stop_reason: "tool_use",
          usage: {
            input_tokens: 10,
            output_tokens: 5,
            cache_read_input_tokens: 0,
            cache_creation_input_tokens: 0,
          },
        };
        return Promise.resolve(message as unknown as Anthropic.Message);
      },
    };
    const planner = new Planner({
      client: { tools: SKILL_AUTHORING_TOOLS, anthropic: { messages } },
      model: "claude-haiku-4-5",
      hardModel: "claude-sonnet-5",
      log: () => undefined,
    });
    await planner.decide({
      trigger: "bootstrap",
      hard: false,
      snapshot: emptySnapshot(),
      goal: null,
      recentFailures: [],
      lessons: [],
      signatures: [],
    });

    assert.equal(sentTools.length, SKILL_AUTHORING_TOOLS.length);
    assert.deepEqual(sentTools.map((t) => t.name).sort(), ["author_skill", "use_skill"]);
    for (const tool of sentTools) assert.equal(isExternalKnowledgeTool(tool), false);
  });
});
