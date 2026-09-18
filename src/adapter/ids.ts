/**
 * Opaque identifiers — the only vocabulary the agent ever sees for "what a thing is".
 *
 * Every namespace below is a `<kind>_<number>` string. The number is drawn from a seeded shuffle
 * of a fixed range on first observation and persisted per world (see `labels.ts`), so:
 *
 * - the same underlying game type always maps to the same id within a world (lessons keep meaning
 *   across sessions and deaths);
 * - the number carries no ordering, frequency, or naming hint (it is neither the game's own
 *   numeric id nor a first-seen counter);
 * - a fresh world gets a fresh permutation, so nothing learned in one calibration run leaks into
 *   the next.
 *
 * Nothing in this file may name a game concept. "entity", "block", "item", "stat" are interface
 * words (a control scheme has them), not game knowledge.
 */

/** The relabeled namespaces. Each one is a separate id space with its own permutation. */
export type OpaqueKind =
  | "entity" // a kind of mobile thing (creature, projectile, dropped pickup, vehicle, …)
  | "block" // a kind of world voxel / placeable
  | "item" // a kind of inventory stack
  | "stat" // a vital number shown on screen (life, sustenance, breath, …)
  | "attr" // a perceivable attribute / state key on an entity, block, item, or self
  | "slot" // an equipment slot (interface, but named opaquely so no game's slot names leak)
  | "cause" // a class of damage / death cause, as a human would read it off the screen
  | "signal" // a nameless perceivable cue (a sound, a particle burst, a screen flash)
  | "teach"; // one piece of in-game teaching content (a milestone toast, a hint, a demonstration)

type OpaqueIdOf<K extends OpaqueKind> = `${K}_${number}`;

export type EntityTypeId = OpaqueIdOf<"entity">;
export type BlockTypeId = OpaqueIdOf<"block">;
export type ItemTypeId = OpaqueIdOf<"item">;
export type StatId = OpaqueIdOf<"stat">;
export type AttributeId = OpaqueIdOf<"attr">;
export type EquipSlotId = OpaqueIdOf<"slot">;
export type CauseId = OpaqueIdOf<"cause">;
export type SignalId = OpaqueIdOf<"signal">;
export type TeachingId = OpaqueIdOf<"teach">;

/** Any relabeled id. */
export type OpaqueId = OpaqueIdOf<OpaqueKind>;

/**
 * A handle to one live entity instance (as opposed to its type). Handles are session-scoped and
 * are never relabeled through the label table — they are minted by the implementation, must not be
 * the game's own instance id, and are only meaningful while the entity is within perception range.
 */
export type EntityHandle = `e${number}`;

/** A handle to an open container UI (a storage or work surface the agent has opened). */
export type ContainerHandle = `c${number}`;

/**
 * A handle for one in-flight action, assigned by the adapter when the action is accepted. Used to
 * correlate `action_result` events and to cancel.
 */
export type ActionHandle = `a${number}`;

/** A reading of one perceivable attribute. Values are numbers or booleans only — never text. */
export interface AttributeReading {
  readonly id: AttributeId;
  readonly value: number | boolean;
}

/** A reading of one on-screen vital stat. */
export interface StatReading {
  readonly id: StatId;
  readonly value: number;
  /** Present when the screen shows a ceiling (a full bar). */
  readonly max?: number;
}
