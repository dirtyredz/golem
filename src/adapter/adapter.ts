/**
 * `GameAdapter` — the agent's ONLY input/output channel.
 *
 * This interface is the clean-room boundary (ADR-009 / ADR-010 / ADR-012) made physical: it
 * exposes the controls (`act`), relabeled observations (`observe`, `inspect`), relabeled events
 * (`subscribe`), and the capability declaration — and nothing else. There is no method on it that
 * returns a real name, a recipe, a mechanic, or the label table. An implementation that adds one
 * has broken the contract, not extended it.
 *
 * The privileged reverse mapping lives in `groundtruth.ts`, is not reachable from this type, and
 * is not re-exported by the agent-facing barrel (`index.ts`).
 *
 * Every argument and return value is plain JSON data, so the same interface can be satisfied
 * in-process (Mineflayer) or over a socket (an in-engine harness).
 */

import type { ActionOptions, ActionRequest, ActionResult } from "./actions.js";
import type { CapabilityDeclaration } from "./capabilities.js";
import type { EventListener, Unsubscribe } from "./events.js";
import type { Vec3 } from "./geometry.js";
import type { EntityHandle } from "./ids.js";
import type { NavigationCosts } from "./navigation.js";
import type { Inspection, ObservationQuery, Snapshot } from "./observation.js";

export type InspectTarget =
  | { readonly kind: "block"; readonly pos: Vec3 }
  | { readonly kind: "entity"; readonly handle: EntityHandle }
  | { readonly kind: "slot"; readonly slot: number };

export interface GameAdapter {
  /** Declared once; stable for the session. */
  readonly capabilities: CapabilityDeclaration;

  /** Pull a bounded snapshot of the local volume. Cheap enough to call before every decision. */
  observe(query?: ObservationQuery): Promise<Snapshot>;

  /** Take a closer look at one thing — the equivalent of pointing the cursor at it. */
  inspect(target: InspectTarget): Promise<Inspection>;

  /**
   * Run one action to completion (or failure / cancellation) and report what was observed.
   * Resolves, never rejects, for any in-contract failure; rejects only on a broken link to the
   * game.
   */
  act(request: ActionRequest, options?: ActionOptions): Promise<ActionResult>;

  /** Push stream of transitions. Listeners must be fast; do not await inside one. */
  subscribe(listener: EventListener): Unsubscribe;

  /**
   * Replace the body's navigation cost table. Honoured by every subsequent `navigate` (and by any
   * pursuit the body does on the agent's behalf), regardless of who issues the action. This is how
   * a learned hazard tag becomes reflex-speed avoidance (`navigation.ts`).
   */
  setNavigationCosts(costs: NavigationCosts): void;

  /** Whether a body currently exists to act with (false between death and respawn). */
  isAlive(): boolean;

  /** Release the body and the link to the game. */
  close(): Promise<void>;
}
