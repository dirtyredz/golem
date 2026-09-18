/**
 * The observation snapshot — what the agent sees when it looks.
 *
 * Delivery is PULL: the agent (planner, skill, reflex scan) calls `observe()` and gets a bounded
 * snapshot of the local volume. Nothing here is remembered by the adapter between calls; the world
 * is its own memory (ADR-006). Every list is capped, so a snapshot is ~constant size whether the
 * world is a minute or a month old — that is what keeps the planner's context budget fixed.
 *
 * All identity is opaque (`ids.ts`); all values are numbers, booleans, positions, or opaque ids.
 * No string from the game reaches this type except through `teaching.ts`, and only under the
 * `teaching.text` capability.
 */

import type { LocalVolume, Orientation, Vec3 } from "./geometry.js";
import type {
  AttributeReading,
  BlockTypeId,
  ContainerHandle,
  EntityHandle,
  EntityTypeId,
  EquipSlotId,
  ItemTypeId,
  StatReading,
} from "./ids.js";
import type { TeachingItem } from "./teaching.js";

/** What the caller asks for. Every field is optional; omitted = the implementation's default. */
export interface ObservationQuery {
  /** Local volume to report blocks and entities from. Clamped to `capabilities.observation.maxVolume`. */
  readonly volume?: LocalVolume;
  /** Cap on nearby entities (nearest first). Clamped to the declared maximum. */
  readonly maxEntities?: number;
  /** Cap on reported blocks (nearest first). Clamped to the declared maximum. */
  readonly maxBlocks?: number;
  /** Skip block reporting entirely (cheaper snapshot for a threat scan). */
  readonly includeBlocks?: boolean;
  /** Skip teaching content (it changes rarely; the planner asks for it, the reflex scan does not). */
  readonly includeTeaching?: boolean;
}

/** The bounds that were actually applied, echoed back so the caller knows the size of its window. */
export interface ObservationBounds {
  readonly volume: LocalVolume;
  readonly maxEntities: number;
  readonly maxBlocks: number;
  /** True when the entity list hit its cap — there is more out there than was reported. */
  readonly entitiesTruncated: boolean;
  /** True when the block list hit its cap. */
  readonly blocksTruncated: boolean;
}

export interface ItemStack {
  readonly item: ItemTypeId;
  readonly count: number;
  /** Perceivable per-stack attributes (a durability bar, a charge level). */
  readonly attrs?: readonly AttributeReading[];
}

export interface InventorySlot {
  /** Index in the agent's own inventory; stable for the life of the session. */
  readonly slot: number;
  readonly stack: ItemStack;
}

export interface EquipmentSlot {
  readonly slot: EquipSlotId;
  /** `null` when empty. */
  readonly stack: ItemStack | null;
}

export interface SelfState {
  readonly position: Vec3;
  readonly orientation: Orientation;
  readonly velocity: Vec3;
  /** Every on-screen vital, as declared in `capabilities.stats`. */
  readonly stats: readonly StatReading[];
  /** Perceivable states of the self (submerged, airborne, burning, …) as opaque attrs. */
  readonly attrs: readonly AttributeReading[];
  /** The stack in the active hand, if any. */
  readonly held: ItemStack | null;
  readonly equipment: readonly EquipmentSlot[];
  /** Ambient light at the observer, 0..1, when the game exposes it (`capabilities.observation.light`). */
  readonly light?: number;
}

export interface EntityObservation {
  readonly handle: EntityHandle;
  readonly type: EntityTypeId;
  /** Absolute position. */
  readonly position: Vec3;
  /** Position relative to self, so a skill can reason about "near" without arithmetic. */
  readonly relative: Vec3;
  readonly velocity: Vec3;
  readonly orientation?: Orientation;
  /** Perceivable states (burning, crouching, holding something, hostile posture …). */
  readonly attrs: readonly AttributeReading[];
  /** When the entity is a dropped pickup, what it carries. */
  readonly carrying?: ItemStack;
}

export interface BlockObservation {
  readonly pos: Vec3;
  readonly type: BlockTypeId;
  /** Perceivable states (open/closed, lit, growth stage …). */
  readonly attrs?: readonly AttributeReading[];
}

/** An open container UI: the slots the agent can see and move stacks in. */
export interface ContainerView {
  readonly handle: ContainerHandle;
  /** The block or entity the container belongs to, when it has a location. */
  readonly at?: Vec3;
  readonly capacity: number;
  readonly slots: readonly InventorySlot[];
}

/**
 * A work surface the agent can `combine` on right now — its grid size as the UI shows it. Present
 * only while one is available (a small grid always at hand, a larger one at a station). The agent
 * discovers what unlocks the larger grid; it is never told.
 */
export interface CombineSurface {
  readonly width: number;
  readonly height: number;
  readonly at?: Vec3;
}

/** Framing-permitted on-screen information that is not a vital stat. */
export interface HudState {
  /** Game-time phase in [0, 1) when the game has a visible day/night cycle. */
  readonly dayPhase?: number;
  /** Timed on-screen effects as icons: opaque attr + remaining duration in ms. */
  readonly effects: readonly { readonly attr: AttributeReading; readonly remainingMs: number }[];
  readonly container: ContainerView | null;
  readonly combine: CombineSurface | null;
}

export interface InventoryState {
  readonly capacity: number;
  readonly slots: readonly InventorySlot[];
  /** Index of the slot currently in the active hand. */
  readonly activeSlot: number;
}

/** The whole snapshot. */
export interface Snapshot {
  /** Monotonic game tick. */
  readonly tick: number;
  /** Wall-clock ms at capture (for the outcome log; the agent should not plan by it). */
  readonly capturedAt: number;
  readonly self: SelfState;
  readonly entities: readonly EntityObservation[];
  /** Non-empty voxels only, exposed faces only; absence means empty space. */
  readonly blocks: readonly BlockObservation[];
  readonly inventory: InventoryState;
  readonly hud: HudState;
  /** In-game teaching currently visible (see `teaching.ts`). Empty when not requested. */
  readonly teaching: readonly TeachingItem[];
  readonly bounds: ObservationBounds;
}

/** What `inspect` returns for a single target — the same shape as the snapshot entry, plus what a closer look reveals. */
export type Inspection =
  | {
      readonly kind: "block";
      readonly block: BlockObservation;
      readonly attrs: readonly AttributeReading[];
    }
  | {
      readonly kind: "entity";
      readonly entity: EntityObservation;
      readonly attrs: readonly AttributeReading[];
    }
  | {
      readonly kind: "item";
      readonly stack: ItemStack;
      readonly attrs: readonly AttributeReading[];
    }
  | { readonly kind: "nothing" };
