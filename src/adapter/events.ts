/**
 * The event stream — PUSH delivery for transitions the reflex layer must react to in milliseconds.
 *
 * Events carry what changed, never a full state; anyone who wants the state calls `observe()`.
 * Events are relabeled like everything else and carry no game text. The stream is best-effort
 * ordered by tick.
 */

import type { ActionResult } from "./actions.js";
import type { Vec3 } from "./geometry.js";
import type {
  AttributeReading,
  BlockTypeId,
  CauseId,
  EntityHandle,
  EntityTypeId,
  ItemTypeId,
  SignalId,
  StatId,
  StatReading,
} from "./ids.js";
import type { TeachingItem } from "./teaching.js";

/** Who or what the game attributes a hit to, when it shows that on screen. */
export type DamageSource =
  | { readonly kind: "entity"; readonly handle: EntityHandle; readonly type: EntityTypeId }
  | { readonly kind: "block"; readonly pos: Vec3; readonly type: BlockTypeId }
  | { readonly kind: "unattributed" };

export type AdapterEvent =
  /** A vital stat went down and the game presented it as a hit. `cause` is the on-screen class. */
  | {
      readonly kind: "damaged";
      readonly tick: number;
      readonly stat: StatId;
      readonly delta: number;
      readonly cause: CauseId | null;
      readonly source: DamageSource;
    }
  /** Any vital changed (up or down). Implementations may coalesce within a tick. */
  | { readonly kind: "stat_changed"; readonly tick: number; readonly stat: StatReading }
  | {
      readonly kind: "entity_appeared";
      readonly tick: number;
      readonly handle: EntityHandle;
      readonly type: EntityTypeId;
      readonly position: Vec3;
    }
  /** `out_of_range`: left perception. `removed`: ceased to exist where the agent could see it. */
  | {
      readonly kind: "entity_left";
      readonly tick: number;
      readonly handle: EntityHandle;
      readonly reason: "out_of_range" | "removed";
    }
  | {
      readonly kind: "block_changed";
      readonly tick: number;
      readonly pos: Vec3;
      readonly from: BlockTypeId | null;
      readonly to: BlockTypeId | null;
    }
  /** A perceivable attribute flipped on self, an entity, or a block. */
  | {
      readonly kind: "attr_changed";
      readonly tick: number;
      readonly subject:
        | { readonly kind: "self" }
        | { readonly kind: "entity"; readonly handle: EntityHandle }
        | { readonly kind: "block"; readonly pos: Vec3 };
      readonly attr: AttributeReading;
    }
  | {
      readonly kind: "inventory_changed";
      readonly tick: number;
      readonly item: ItemTypeId;
      readonly delta: number;
    }
  /** The promise of `act()` resolved; mirrored here so the reflex bus sees it too. */
  | { readonly kind: "action_result"; readonly tick: number; readonly result: ActionResult }
  | {
      readonly kind: "died";
      readonly tick: number;
      readonly position: Vec3;
      readonly cause: CauseId | null;
      readonly source: DamageSource;
      readonly statsAtDeath: readonly StatReading[];
    }
  | { readonly kind: "respawned"; readonly tick: number; readonly position: Vec3 }
  /** New in-game teaching became visible (a toast popped, a pattern unlocked). */
  | { readonly kind: "teaching"; readonly tick: number; readonly item: TeachingItem }
  /** A nameless cue: a sound, a flash, a burst. `from` when it has a direction. */
  | {
      readonly kind: "signal";
      readonly tick: number;
      readonly signal: SignalId;
      readonly from?: Vec3;
    }
  /** The body's link to the game changed. The process must survive `lost` (see GOTCHAS). */
  | {
      readonly kind: "session";
      readonly tick: number;
      readonly state: "connected" | "lost" | "reconnecting";
    };

export type EventKind = AdapterEvent["kind"];

export type EventListener = (event: AdapterEvent) => void;

/** Returned by `subscribe`; call to stop receiving. */
export type Unsubscribe = () => void;
