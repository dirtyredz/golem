/**
 * A skill's public face and the index of them. The SIGNATURE is all that enters the planner's
 * prompt (name, args, description, preconditions); the body is executed, never read into context
 * (ADR-006). Skills are authored by the planner against the ADAPTER API — opaque ids only, never
 * Mineflayer, never a game name.
 *
 * The contract a skill file must satisfy lives here too, because the signature and the runnable
 * body ship together in one module.
 */

import type { GameAdapter, ObservedEffect } from "../adapter/index.js";

export interface SkillArg {
  readonly name: string;
  readonly description: string;
}

export interface SkillSignature {
  /** Stable id; also the filename stem under `data/skills/`. */
  readonly id: string;
  /** What the skill does, in opaque terms. */
  readonly description: string;
  readonly args: readonly SkillArg[];
  /** What must hold for it to make sense to run (opaque). */
  readonly preconditions?: string;
}

/** What a skill reports back. `void` is treated as `done`. */
export interface SkillResult {
  readonly status: "done" | "failed";
  /** A short opaque note for the log / repair loop. */
  readonly detail?: string;
  /** Effects the skill wants surfaced (optional; the executor also records action effects). */
  readonly effects?: readonly ObservedEffect[];
}

/** The limited surface a skill is handed besides the adapter. No fs, no require, no clock beyond this. */
export interface SkillContext {
  /** Emit an opaque line to the run log. */
  log(line: string): void;
  /** Aborted when the hard timeout fires or the run is cancelled; a good skill checks it. */
  readonly signal: AbortSignal;
  /** Sleep that rejects promptly when the signal aborts. */
  sleep(ms: number): Promise<void>;
}

export type SkillRun = (
  world: GameAdapter,
  ctx: SkillContext,
  args: Record<string, unknown>,
) => Promise<SkillResult | void>;

/** The shape a `data/skills/*.mjs` module must export. */
export interface SkillModule {
  readonly signature: SkillSignature;
  readonly run: SkillRun;
}

/** The searchable text for a signature — what retrieval matches a goal against. */
export function signatureText(sig: SkillSignature): string {
  const args = sig.args.map((a) => `${a.name} ${a.description}`).join(" ");
  return `${sig.id} ${sig.description} ${args} ${sig.preconditions ?? ""}`.trim();
}

/** A one-line rendering for the cached prompt block. */
export function signatureLine(sig: SkillSignature): string {
  const args = sig.args.map((a) => a.name).join(", ");
  const pre = sig.preconditions ? ` [needs: ${sig.preconditions}]` : "";
  return `${sig.id}(${args}) — ${sig.description}${pre}`;
}

/** The in-memory index of loaded skills, keyed by id. */
export class SignatureIndex {
  private readonly modules = new Map<string, SkillModule>();

  set(module: SkillModule): void {
    this.modules.set(module.signature.id, module);
  }

  get(id: string): SkillModule | undefined {
    return this.modules.get(id);
  }

  has(id: string): boolean {
    return this.modules.has(id);
  }

  signatures(): readonly SkillSignature[] {
    return [...this.modules.values()].map((m) => m.signature);
  }

  /** `{ id, text }` pairs for retrieval. */
  retrievable(): readonly { readonly id: string; readonly text: string }[] {
    return this.signatures().map((s) => ({ id: s.id, text: signatureText(s) }));
  }

  count(): number {
    return this.modules.size;
  }
}
