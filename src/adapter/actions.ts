/**
 * The action vocabulary — the "controls". Interface knowledge, legitimately given (ADR-012).
 *
 * Granularity: one level above raw input. `navigate` is a single call because route planning is
 * deterministic code behind the adapter (ADR-005) — the agent names a destination, never a path.
 * `combine` is "arrange items, see what happens", never a recipe lookup. Every action returns an
 * OBSERVED result (what changed in the window of the action), never a promised semantic outcome:
 * "break succeeded" means the voxel is gone, not that anything useful dropped.
 *
 * One body action runs at a time. A new action with `preempt: true` (the reflex layer's right)
 * cancels the running one, whose result then reports `cancelled`.
 */

import type { BlockFace, Vec3 } from "./geometry.js";
import type {
  ActionHandle,
  AttributeReading,
  BlockTypeId,
  CauseId,
  ContainerHandle,
  EntityHandle,
  EquipSlotId,
  ItemTypeId,
  StatId,
} from "./ids.js";
import type { ItemPattern } from "./teaching.js";

export type NavTarget =
  | { readonly kind: "point"; readonly pos: Vec3 }
  | { readonly kind: "entity"; readonly handle: EntityHandle };

export type InteractTarget =
  | { readonly kind: "block"; readonly pos: Vec3; readonly face?: BlockFace }
  | { readonly kind: "entity"; readonly handle: EntityHandle };

/** Low-level locomotion for the cases pathing cannot express (a ledge, a swim, a dodge). */
export interface MoveControls {
  readonly forward?: -1 | 0 | 1;
  readonly strafe?: -1 | 0 | 1;
  readonly jump?: boolean;
  readonly sprint?: boolean;
  readonly crouch?: boolean;
  readonly look?: { readonly yaw: number; readonly pitch: number };
}

export type ActionRequest =
  /** Deterministic pathing to a target; stops within `tolerance` (voxels, default implementation's). */
  | { readonly kind: "navigate"; readonly target: NavTarget; readonly tolerance?: number }
  /** Hold a set of controls for a duration. */
  | { readonly kind: "move"; readonly controls: MoveControls; readonly durationMs: number }
  /** Turn to face a point or entity without moving. */
  | { readonly kind: "look"; readonly at: NavTarget }
  /** Remove the voxel at `pos` with whatever is held. */
  | { readonly kind: "break"; readonly pos: Vec3 }
  /** Put the held stack (or `slot`) against a face of the voxel at `pos`. */
  | { readonly kind: "place"; readonly pos: Vec3; readonly face: BlockFace; readonly slot?: number }
  /** "Use" on a target: open, toggle, feed, mount, talk — whatever the game does. */
  | { readonly kind: "interact"; readonly target: InteractTarget }
  /** Use the held stack on nothing in particular (consume, throw, charge) for up to `durationMs`. */
  | { readonly kind: "use_held"; readonly durationMs?: number }
  /** Strike an entity. `ranged` asks the body to use a held launcher if it has one; else melee. */
  | { readonly kind: "attack"; readonly handle: EntityHandle; readonly ranged?: boolean }
  /** Arrange items on the currently available combine surface and take whatever results. */
  | { readonly kind: "combine"; readonly inputs: ItemPattern; readonly count?: number }
  /** Move an inventory slot into an equipment slot (or unequip with `from: null`). */
  | { readonly kind: "equip"; readonly slot: EquipSlotId; readonly from: number | null }
  /** Make an inventory slot the active hand. */
  | { readonly kind: "select"; readonly slot: number }
  /** Drop `count` from a slot (default: whole stack). */
  | { readonly kind: "drop"; readonly slot: number; readonly count?: number }
  /** Move stacks between own inventory and an open container. */
  | {
      readonly kind: "transfer";
      readonly container: ContainerHandle;
      readonly from: { readonly own: number } | { readonly container: number };
      readonly to: { readonly own: number } | { readonly container: number };
      readonly count?: number;
    }
  /** Walk onto / pick up a dropped pickup entity. Games with auto-pickup treat it as `navigate`. */
  | { readonly kind: "collect"; readonly handle: EntityHandle }
  /** Close any open container UI. */
  | { readonly kind: "close" }
  /** Do nothing for a while (let the world act). */
  | { readonly kind: "wait"; readonly durationMs: number }
  /** Cancel the running action, if any. */
  | { readonly kind: "stop" }
  /** Choose to respawn after death (only meaningful while dead; see `capabilities.respawn`). */
  | { readonly kind: "respawn" };

export type ActionKind = ActionRequest["kind"];

export interface ActionOptions {
  /** Cancel whatever is running first. Reserved for the reflex layer. */
  readonly preempt?: boolean;
  /** Give up after this long; the result reports `timeout`. */
  readonly timeoutMs?: number;
}

/** Why an action did not complete. Fixed vocabulary; no game text. */
export type FailureReason =
  | "unsupported" // the implementation does not declare this action
  | "unreachable" // pathing found no route
  | "out_of_range" // target too far to act on
  | "no_such_target" // handle / position no longer valid
  | "nothing_happened" // the game accepted the input and nothing observable changed
  | "blocked" // the game refused (invalid placement, empty hand, wrong surface, …)
  | "interrupted" // an event (damage, death) stopped it
  | "timeout"
  | "dead"; // no body to act with

/** One observed change during the action's window. Also emitted on the event stream. */
export type ObservedEffect =
  | { readonly kind: "moved"; readonly from: Vec3; readonly to: Vec3 }
  | {
      readonly kind: "block_changed";
      readonly pos: Vec3;
      readonly from: BlockTypeId | null;
      readonly to: BlockTypeId | null;
    }
  | { readonly kind: "item_gained"; readonly item: ItemTypeId; readonly count: number }
  | { readonly kind: "item_lost"; readonly item: ItemTypeId; readonly count: number }
  | { readonly kind: "stat_changed"; readonly stat: StatId; readonly delta: number }
  | {
      readonly kind: "attr_changed";
      readonly subject:
        | { readonly kind: "self" }
        | { readonly kind: "entity"; readonly handle: EntityHandle }
        | { readonly kind: "block"; readonly pos: Vec3 };
      readonly attr: AttributeReading;
    }
  | { readonly kind: "entity_left"; readonly handle: EntityHandle }
  | { readonly kind: "damaged"; readonly cause: CauseId | null };

export interface ActionResult {
  readonly handle: ActionHandle;
  readonly kind: ActionKind;
  readonly status: "done" | "failed" | "cancelled";
  readonly reason?: FailureReason;
  /** Everything the body noticed between start and end, in order. */
  readonly effects: readonly ObservedEffect[];
  readonly startedTick: number;
  readonly endedTick: number;
}
