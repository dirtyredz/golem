/**
 * What a reflex rule is. One rule per file under `rules/`; each is a small deterministic state
 * machine over adapter events and the periodic threat scan, and returns an INTENT — an action
 * request with a priority and a hold — never acts itself. The layer (`reflex-layer.ts`)
 * arbitrates between intents and issues the winner with `preempt: true`.
 *
 * Rules must be synchronous and fast: they run inside the adapter's event listener.
 */

import type { ActionRequest, AdapterEvent, Snapshot } from "../adapter/index.js";
import type { MortalityAnchor } from "../memory/mortality.js";
import type { TagReader } from "../memory/tags.js";
import type { ReflexParams } from "./params.js";

export interface ReflexIntent {
  /** Which rule asked (for the log / outcome record). */
  readonly rule: string;
  /** Higher wins. A running intent yields only to a strictly higher one, or once its hold expires. */
  readonly priority: number;
  /** How long this intent keeps the body once dispatched, in ms. */
  readonly holdMs: number;
  readonly request: ActionRequest;
  /** Give-up for the action itself. */
  readonly timeoutMs?: number;
}

export interface RuleContext {
  readonly params: ReflexParams;
  readonly tags: TagReader;
  /** The most recent scan snapshot (blocks omitted), or null before the first scan. */
  readonly lastScan: Snapshot | null;
  /** The learned fatal-stat anchor, if any (ADR-017). */
  readonly mortality: MortalityAnchor | null;
  /** Wall-clock ms; injected so rules are testable. */
  readonly now: number;
}

export interface ReflexRule {
  readonly name: string;
  /** React to one pushed event. */
  onEvent?(event: AdapterEvent, ctx: RuleContext): ReflexIntent | null;
  /** React to the periodic threat scan. */
  onScan?(snapshot: Snapshot, ctx: RuleContext): ReflexIntent | null;
}

/**
 * Priorities, highest first, so the ordering is in one place. Engage outranks avoid on purpose:
 * a threat close enough to engage is always inside the avoid radius too, so the other order would
 * make the engage rule unreachable (found live — the agent only ever kited).
 */
export const PRIORITY = Object.freeze({
  flee: 40,
  retreat: 30,
  engage: 20,
  avoid: 10,
});
