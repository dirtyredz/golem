/**
 * Turning Mineflayer state into opaque readings. Every real name is minted through the
 * `LabelMinter` HERE, at the edge, so nothing downstream ever handles a raw string.
 *
 * What counts as perceivable is "what a player sees on screen": vitals as bars, entity/self states
 * with a visible cue (burning, crouching, sprinting, on ground, in water), block states the model
 * shows (open, lit, facing …), item durability. Anything without an on-screen cue stays out.
 *
 * The three vitals are declared as bounded `stat_N` only. Nothing marks one as life (ADR-017).
 */

import type { Bot } from "mineflayer";
import type { Block } from "prismarine-block";
import type { Entity } from "prismarine-entity";
import type { Item } from "prismarine-item";

import type { Orientation, Vec3 } from "../adapter/geometry.js";
import type {
  AttributeReading,
  EntityTypeId,
  EquipSlotId,
  StatId,
  StatReading,
} from "../adapter/ids.js";
import type { LabelMinter } from "../adapter/labels.js";
import type { EquipmentSlot, ItemStack } from "../adapter/observation.js";

/** The on-screen vitals, by the key they are minted under, with the range the bar shows. */
/** A bar the server has not reported yet reads full — that is what the screen shows. */
const fullUnlessReported = (value: number | undefined, max: number): number =>
  typeof value === "number" ? value : max;

export const VITALS = [
  { key: "health", min: 0, max: 20, read: (bot: Bot) => fullUnlessReported(bot.health, 20) },
  { key: "food", min: 0, max: 20, read: (bot: Bot) => fullUnlessReported(bot.food, 20) },
  { key: "oxygen", min: 0, max: 20, read: (bot: Bot) => fullUnlessReported(bot.oxygenLevel, 20) },
] as const;

/** Equipment slots as the inventory screen shows them: key → Mineflayer window slot. */
export const EQUIPMENT_SLOTS = [
  { key: "head", windowSlot: 5 },
  { key: "chest", windowSlot: 6 },
  { key: "legs", windowSlot: 7 },
  { key: "feet", windowSlot: 8 },
  { key: "offhand", windowSlot: 45 },
] as const;

/** Player inventory is window slots 9..44 (27 main + 9 hotbar); own slot index = window slot − 9. */
export const INVENTORY_WINDOW_OFFSET = 9;
export const INVENTORY_CAPACITY = 36;

const AIR_NAMES = new Set(["air", "cave_air", "void_air"]);

export function isEmptyBlock(block: Block | null): boolean {
  return block === null || AIR_NAMES.has(block.name);
}

export function toVec3(v: { x: number; y: number; z: number }): Vec3 {
  return { x: v.x, y: v.y, z: v.z };
}

export function statId(labels: LabelMinter, key: (typeof VITALS)[number]["key"]): StatId {
  return labels.mint("stat", key);
}

export function readVitals(labels: LabelMinter, bot: Bot): StatReading[] {
  return VITALS.map((v) => ({ id: statId(labels, v.key), value: v.read(bot), max: v.max }));
}

export function equipSlotId(labels: LabelMinter, key: string): EquipSlotId {
  return labels.mint("slot", key);
}

export function entityTypeId(labels: LabelMinter, entity: Entity): EntityTypeId {
  // `name` is the registry key for mobs/objects; players have none, so they share one key.
  const key = entity.type === "player" ? "player" : (entity.name ?? entity.type);
  return labels.mint("entity", key);
}

export function readItemStack(labels: LabelMinter, item: Item): ItemStack {
  const attrs: AttributeReading[] = [];
  if (item.maxDurability > 0) {
    attrs.push({
      id: labels.mint("attr", "durability"),
      value: item.maxDurability - item.durabilityUsed,
    });
  }
  const stack: ItemStack = { item: labels.mint("item", item.name), count: item.count };
  return attrs.length > 0 ? { ...stack, attrs } : stack;
}

export function readEquipment(labels: LabelMinter, bot: Bot): EquipmentSlot[] {
  return EQUIPMENT_SLOTS.map(({ key, windowSlot }) => {
    const item = bot.inventory.slots[windowSlot] ?? null;
    return { slot: equipSlotId(labels, key), stack: item ? readItemStack(labels, item) : null };
  });
}

export function readOrientation(entity: Entity): Orientation {
  return { yaw: entity.yaw, pitch: entity.pitch };
}

/** Entity metadata index 0 is the shared "entity flags" byte (burning, crouching, sprinting, …). */
function entityFlags(entity: Entity): number {
  const flags = entity.metadata[0];
  return typeof flags === "number" ? flags : 0;
}

export function readEntityAttrs(labels: LabelMinter, entity: Entity): AttributeReading[] {
  const flags = entityFlags(entity);
  return [
    { id: labels.mint("attr", "on_fire"), value: (flags & 0x01) !== 0 },
    { id: labels.mint("attr", "crouching"), value: (flags & 0x02) !== 0 },
    { id: labels.mint("attr", "sprinting"), value: (flags & 0x08) !== 0 },
    { id: labels.mint("attr", "on_ground"), value: entity.onGround },
  ];
}

export function readSelfAttrs(labels: LabelMinter, bot: Bot): AttributeReading[] {
  const self = bot.entity;
  // Mineflayer's physics plugin sets these on the self entity; prismarine-entity does not type them.
  const fluids = self as { isInWater?: boolean; isInLava?: boolean };
  return [
    ...readEntityAttrs(labels, self),
    { id: labels.mint("attr", "in_water"), value: fluids.isInWater === true },
    { id: labels.mint("attr", "in_lava"), value: fluids.isInLava === true },
    { id: labels.mint("attr", "sneaking"), value: bot.controlState.sneak },
  ];
}

/**
 * Block states as the model shows them. Boolean and numeric properties pass as values; an enum
 * property (`facing=north`) becomes a boolean attr keyed by `prop=value`, since readings carry no
 * strings.
 */
export function readBlockAttrs(labels: LabelMinter, block: Block): AttributeReading[] {
  const attrs: AttributeReading[] = [];
  let props: Record<string, string | number | boolean>;
  try {
    props = block.getProperties();
  } catch {
    return attrs;
  }
  for (const [prop, value] of Object.entries(props)) {
    if (typeof value === "boolean" || typeof value === "number") {
      attrs.push({ id: labels.mint("attr", `${block.name}.${prop}`), value });
    } else if (value === "true" || value === "false") {
      attrs.push({ id: labels.mint("attr", `${block.name}.${prop}`), value: value === "true" });
    } else {
      attrs.push({ id: labels.mint("attr", `${block.name}.${prop}=${value}`), value: true });
    }
  }
  return attrs;
}

/** Timed on-screen effect icons on the self. */
export function readEffects(
  labels: LabelMinter,
  bot: Bot,
): { attr: AttributeReading; remainingMs: number }[] {
  const out: { attr: AttributeReading; remainingMs: number }[] = [];
  const effects = bot.entity.effects as unknown;
  if (typeof effects !== "object" || effects === null) return out;
  for (const effect of Object.values(effects as Record<string, unknown>)) {
    const e = effect as { id?: number; amplifier?: number; duration?: number };
    if (typeof e.id !== "number") continue;
    const name = bot.registry.effects[e.id]?.name ?? `effect_${e.id}`;
    out.push({
      attr: { id: labels.mint("attr", `effect.${name}`), value: (e.amplifier ?? 0) + 1 },
      remainingMs: ((e.duration ?? 0) * 1000) / 20,
    });
  }
  return out;
}
