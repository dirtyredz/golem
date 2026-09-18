/**
 * In-game teaching content — the ONE sanctioned channel for mechanics (ADR-012 / ADR-013).
 *
 * A milestone toast, an unlocked example pattern, a hint sign, a demonstrated structure, an NPC
 * showing something: all arrive here, relabeled, exactly as a first-time player would perceive
 * them. Nothing in this file is ever populated from a wiki, a recipe registry, or an out-of-band
 * hint; if the game did not put it on screen, the adapter cannot emit it.
 *
 * Content is STRUCTURED first: a teaching item points at opaque ids and may carry a pattern or a
 * spatial layout. Free text is a separate, capability-gated field: on the calibration rig the
 * model recognises phrasing and text would leak priors, so `teaching.text` is off there; on a game
 * with no priors (the target) text hints are exactly what needs testing, so it is on. The run
 * records the flag so the probe can weigh discoveries accordingly.
 */

import type { Vec3 } from "./geometry.js";
import type { BlockTypeId, EntityTypeId, ItemTypeId, OpaqueId, TeachingId } from "./ids.js";

/** A 2-D arrangement of item types, `null` = empty cell. Row-major. */
export type ItemPattern = readonly (readonly (ItemTypeId | null)[])[];

/** A 3-D arrangement of block types, as offsets from an anchor. */
export interface BlockLayout {
  readonly cells: readonly { readonly offset: Vec3; readonly type: BlockTypeId }[];
}

export type TeachingContent =
  /** A progress marker the game showed (a toast, an unlocked badge). `refs` are the things it depicted. */
  | { readonly kind: "milestone"; readonly refs: readonly OpaqueId[] }
  /** An example the game revealed of items arranged into a result (an unlocked pattern entry). */
  | { readonly kind: "pattern"; readonly inputs: ItemPattern; readonly output: ItemTypeId }
  /** A structure the game shows assembled (a built example, a demonstration). */
  | { readonly kind: "structure"; readonly layout: BlockLayout; readonly at?: Vec3 }
  /** An entity performing something the agent could imitate (an NPC demonstration). */
  | {
      readonly kind: "demonstration";
      readonly actor: EntityTypeId;
      readonly refs: readonly OpaqueId[];
      readonly at?: Vec3;
    }
  /** A hint the game placed in the world (a sign, a plaque, a tooltip) pointing at some things. */
  | { readonly kind: "hint"; readonly refs: readonly OpaqueId[]; readonly at?: Vec3 };

export interface TeachingItem {
  /** Stable per underlying piece of content: the same toast seen twice has the same id. */
  readonly id: TeachingId;
  readonly content: TeachingContent;
  /** Tick at which it became visible. */
  readonly since: number;
  /**
   * The content's on-screen text with every game name replaced by its opaque id. Present ONLY
   * when `capabilities.teaching.text` is true; the string filter in the implementation is the
   * last line of defence and the probe records that the run had text on.
   */
  readonly text?: string;
}
