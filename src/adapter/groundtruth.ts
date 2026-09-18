/**
 * The PRIVILEGED ground-truth channel. For `src/probe/` and `src/watch/` ONLY.
 *
 * `GroundTruthView` is the reverse of the label table: opaque id → real key. The probe needs it to
 * score discoveries against reality; the viewer needs it to show a human real names. The agent
 * layers (planner, skills, reflex, memory, learning, optimizer) must never reach it, and the
 * separation is structural, not a comment:
 *
 * 1. `GameAdapter` has no member that returns or references this type.
 * 2. This file is NOT re-exported by the agent-facing barrel `src/adapter/index.ts`.
 * 3. `.oxlintrc.json` forbids `src/{planner,skills,reflex,memory,learning,optimizer}/` from
 *    importing it (`no-restricted-imports`).
 * 4. An implementation hands back an `AdapterBundle`; the composition root (`src/index.ts`)
 *    splits it, passing `agent` down the stack and `groundTruth` only to probe/watch.
 */

import type { GameAdapter } from "./adapter.js";
import type { OpaqueId } from "./ids.js";
import type { RealKey } from "./labels.js";

export interface GroundTruthView {
  readonly worldId: string;
  /** Resolve one opaque id; `undefined` if it was never minted in this world. */
  resolve(id: OpaqueId): RealKey | undefined;
  /** The whole table, for scoring and for the viewer's legend. */
  entries(): readonly { readonly id: OpaqueId; readonly real: RealKey }[];
  /** Replace every opaque id in a string with `<key>` for human reading (lessons, logs). */
  unrelabel(text: string): string;
}

/**
 * What an implementation produces. The two faces are separate objects on purpose: the agent
 * receives `agent`, and only `agent`.
 */
export interface AdapterBundle {
  readonly agent: GameAdapter;
  readonly groundTruth: GroundTruthView;
}
