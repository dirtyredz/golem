/**
 * The planner's one job: given the bounded context, make ONE decision — select a skill or author a
 * new one — and account for what it cost. It assembles the prompt (the pure `prompt.ts`), routes to
 * the default or hard model (ADR-008/ADR-023), calls the LLM with EXACTLY the skill-authoring tool
 * set (`client.ts`), parses the single tool call, and produces a `decision` record payload with
 * per-call token/cost accounting (docs/BACKLOG.md).
 *
 * It does not run the skill and does not write to disk — the loop does both. It emits the decision
 * payload by returning it; keeping the LLM call free of I/O keeps it unit-testable with a fake
 * client.
 */

import type Anthropic from "@anthropic-ai/sdk";

import type { Snapshot } from "../adapter/index.js";
import type { LessonRecord } from "../memory/lessons.js";
import type { DecisionPayload, DecisionTrigger, SkillChoice } from "../memory/outcome-log.js";
import type { SkillArg, SkillSignature } from "../skills/signature.js";
import type { PlannerClient } from "./client.js";
import { computeCost } from "./pricing.js";
import { assemblePrompt, assembleRepairPrompt } from "./prompt.js";

export interface PlannerDecideInput {
  readonly trigger: DecisionTrigger;
  readonly hard: boolean;
  readonly snapshot: Snapshot;
  readonly goal: string | null;
  readonly recentFailures: readonly string[];
  readonly lessons: readonly LessonRecord[];
  readonly signatures: readonly SkillSignature[];
}

export type PlannerAction =
  | { readonly kind: "use_skill"; readonly skillId: string; readonly args: Record<string, unknown> }
  | {
      readonly kind: "author_skill";
      readonly skillId: string;
      readonly signature: SkillSignature;
      readonly code: string;
      readonly args: Record<string, unknown>;
    }
  | { readonly kind: "none" };

export interface PlannerDecision {
  readonly action: PlannerAction;
  /** Ready to append to the outcome log as a `decision` record. */
  readonly payload: DecisionPayload;
}

/** The minimal shape of the Anthropic client the planner uses — lets tests inject a fake. */
export interface MessagesApi {
  create(body: Anthropic.MessageCreateParamsNonStreaming): Promise<Anthropic.Message>;
}

export interface PlannerOptions {
  readonly client: Pick<PlannerClient, "tools"> & {
    readonly anthropic: { readonly messages: MessagesApi };
  };
  readonly model: string;
  readonly hardModel: string;
  readonly maxTokens?: number;
  readonly log: (line: string) => void;
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
}

function asString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function parseArgs(input: Record<string, unknown>): SkillArg[] {
  const raw = input["args"];
  if (!Array.isArray(raw)) return [];
  return raw.map((a) => {
    const r = asRecord(a);
    return { name: asString(r["name"]), description: asString(r["description"]) };
  });
}

export class Planner {
  private readonly maxTokens: number;

  constructor(private readonly options: PlannerOptions) {
    this.maxTokens = options.maxTokens ?? 4096;
  }

  async decide(input: PlannerDecideInput): Promise<PlannerDecision> {
    const model = input.hard ? this.options.hardModel : this.options.model;
    const { system, user } = assemblePrompt({
      trigger: input.trigger,
      snapshot: input.snapshot,
      goal: input.goal,
      recentFailures: input.recentFailures,
      lessons: input.lessons,
      signatures: input.signatures,
    });

    // Cache the stable prefix: mark a breakpoint on the last cached system block.
    const cachedIndex = system.reduce((last, b, i) => (b.cache ? i : last), -1);
    const systemParam: Anthropic.TextBlockParam[] = system.map((block, i) => ({
      type: "text",
      text: block.text,
      ...(i === cachedIndex ? { cache_control: { type: "ephemeral" as const } } : {}),
    }));

    const message = await this.options.client.anthropic.messages.create({
      model,
      max_tokens: this.maxTokens,
      system: systemParam,
      messages: [{ role: "user", content: user }],
      tools: [...this.options.client.tools],
      tool_choice: { type: "any" },
    });

    const cost = computeCost(model, {
      input_tokens: message.usage.input_tokens,
      output_tokens: message.usage.output_tokens,
      cache_read_input_tokens: message.usage.cache_read_input_tokens,
      cache_creation_input_tokens: message.usage.cache_creation_input_tokens,
    });
    if (!cost.modelKnown)
      this.options.log(`WARNING: unknown model "${model}"; cost over-estimated`);

    const tokens = { input: cost.input, output: cost.output, cached: cost.cached };
    const toolUse = message.content.find((b): b is Anthropic.ToolUseBlock => b.type === "tool_use");

    if (!toolUse) {
      this.options.log(`no tool call (stop_reason ${message.stop_reason ?? "?"})`);
      return {
        action: { kind: "none" },
        payload: {
          trigger: input.trigger,
          hard: input.hard,
          model,
          goal: input.goal ?? "(none)",
          rationale: "no tool call returned",
          skill: null,
          tokens,
          costUsd: cost.costUsd,
        },
      };
    }

    const args = asRecord(toolUse.input);
    const goal = asString(args["goal"], input.goal ?? "(unstated)");
    const rationale = asString(args["rationale"], "(none given)");

    if (toolUse.name === "author_skill") {
      const skillId = asString(args["id"]);
      const signature: SkillSignature = {
        id: skillId,
        description: asString(args["description"]),
        args: parseArgs(args),
        ...(typeof args["preconditions"] === "string"
          ? { preconditions: args["preconditions"] }
          : {}),
      };
      const choice: SkillChoice = { mode: "authored", id: skillId };
      return {
        action: {
          kind: "author_skill",
          skillId,
          signature,
          code: asString(args["code"]),
          args: asRecord(args["args"]),
        },
        payload: this.payload(input, model, goal, rationale, choice, tokens, cost.costUsd),
      };
    }

    // use_skill (the default forced tool set has only these two).
    const skillId = asString(args["skill_id"]);
    const choice: SkillChoice = { mode: "selected", id: skillId };
    return {
      action: { kind: "use_skill", skillId, args: asRecord(args["args"]) },
      payload: this.payload(input, model, goal, rationale, choice, tokens, cost.costUsd),
    };
  }

  private payload(
    input: PlannerDecideInput,
    model: string,
    goal: string,
    rationale: string,
    skill: SkillChoice,
    tokens: DecisionPayload["tokens"],
    costUsd: number,
  ): DecisionPayload {
    return {
      trigger: input.trigger,
      hard: input.hard,
      model,
      goal,
      rationale,
      skill,
      tokens,
      costUsd,
    };
  }

  /**
   * One Voyager repair call: feed back the failed skill's source, the failure, and a fresh
   * snapshot; get corrected code. Uses the same clean tool set, forced to `author_skill`. Returns
   * the new code (or null if the model produced none) and a `decision` payload for the log.
   */
  async repairSkill(
    request: RepairInput,
  ): Promise<{ readonly code: string | null; readonly payload: DecisionPayload }> {
    const model = request.hard ? this.options.hardModel : this.options.model;
    const { system, user } = assembleRepairPrompt({
      signatures: request.signatures,
      skillId: request.skillId,
      goal: request.goal,
      previousCode: request.previousCode,
      failureReason: request.failureReason,
      snapshot: request.snapshot,
    });
    const cachedIndex = system.reduce((last, b, i) => (b.cache ? i : last), -1);
    const systemParam: Anthropic.TextBlockParam[] = system.map((block, i) => ({
      type: "text",
      text: block.text,
      ...(i === cachedIndex ? { cache_control: { type: "ephemeral" as const } } : {}),
    }));

    const message = await this.options.client.anthropic.messages.create({
      model,
      max_tokens: this.maxTokens,
      system: systemParam,
      messages: [{ role: "user", content: user }],
      tools: [...this.options.client.tools],
      tool_choice: { type: "tool", name: "author_skill" },
    });
    const cost = computeCost(model, {
      input_tokens: message.usage.input_tokens,
      output_tokens: message.usage.output_tokens,
      cache_read_input_tokens: message.usage.cache_read_input_tokens,
      cache_creation_input_tokens: message.usage.cache_creation_input_tokens,
    });
    const tokens = { input: cost.input, output: cost.output, cached: cost.cached };
    const toolUse = message.content.find((b): b is Anthropic.ToolUseBlock => b.type === "tool_use");
    const args = asRecord(toolUse?.input);
    const code = typeof args["code"] === "string" ? args["code"] : null;
    const payload: DecisionPayload = {
      trigger: "goal_failed",
      hard: request.hard,
      model,
      goal: request.goal ?? "(unstated)",
      rationale: asString(args["rationale"], `repair ${request.skillId}`),
      skill: { mode: "authored", id: request.skillId },
      tokens,
      costUsd: cost.costUsd,
    };
    return { code, payload };
  }
}

export interface RepairInput {
  readonly skillId: string;
  readonly signatures: readonly SkillSignature[];
  readonly goal: string | null;
  readonly previousCode: string | null;
  readonly failureReason: string;
  readonly snapshot: Snapshot | null;
  readonly hard: boolean;
}
