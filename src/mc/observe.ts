/**
 * Building the bounded `Snapshot` (docs/ADAPTER.md "Observation"). Pull only: nothing is cached
 * between calls; the world is its own memory.
 *
 * Defaults (ADAPTER left these to the implementation): a 16×8×16 half-extent box, up to 32 entities
 * and 512 blocks, nearest-first, exposed faces only. A block is reported when it is non-empty and at
 * least one of its six neighbours is empty space; unloaded neighbours count as not exposed. The
 * default volume is ~18k `blockAt` lookups, fine at planner cadence; reflex scans pass
 * `includeBlocks: false`.
 */

import type { Bot } from "mineflayer";
import type { Block } from "prismarine-block";
import type { Entity } from "prismarine-entity";
import { Vec3 as MfVec3 } from "vec3";

import type { LocalVolume, Vec3 } from "../adapter/geometry.js";
import type { LabelMinter } from "../adapter/labels.js";
import type {
  BlockObservation,
  EntityObservation,
  HudState,
  InventorySlot,
  InventoryState,
  ObservationBounds,
  ObservationQuery,
  SelfState,
  Snapshot,
} from "../adapter/observation.js";
import type { EntityHandles } from "./handles.js";
import {
  INVENTORY_CAPACITY,
  INVENTORY_WINDOW_OFFSET,
  entityTypeId,
  isEmptyBlock,
  readBlockAttrs,
  readEffects,
  readEntityAttrs,
  readEquipment,
  readItemStack,
  readOrientation,
  readSelfAttrs,
  readVitals,
  toVec3,
} from "./perception.js";

export const OBSERVATION_LIMITS = {
  defaultVolume: { halfX: 16, halfY: 8, halfZ: 16 } satisfies LocalVolume,
  maxVolume: { halfX: 24, halfY: 12, halfZ: 24 } satisfies LocalVolume,
  maxEntities: 32,
  maxBlocks: 512,
} as const;

const NEIGHBOUR_OFFSETS = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
] as const;

export interface ObserveContext {
  readonly bot: Bot;
  readonly labels: LabelMinter;
  readonly handles: EntityHandles;
  readonly tick: number;
}

function clampVolume(requested: LocalVolume | undefined): LocalVolume {
  const v = requested ?? OBSERVATION_LIMITS.defaultVolume;
  const max = OBSERVATION_LIMITS.maxVolume;
  return {
    halfX: Math.min(Math.max(0, Math.floor(v.halfX)), max.halfX),
    halfY: Math.min(Math.max(0, Math.floor(v.halfY)), max.halfY),
    halfZ: Math.min(Math.max(0, Math.floor(v.halfZ)), max.halfZ),
  };
}

function clampCap(requested: number | undefined, max: number): number {
  return Math.min(Math.max(0, Math.floor(requested ?? max)), max);
}

export function isInsideVolume(origin: Vec3, volume: LocalVolume, p: Vec3): boolean {
  return (
    Math.abs(p.x - origin.x) <= volume.halfX &&
    Math.abs(p.y - origin.y) <= volume.halfY &&
    Math.abs(p.z - origin.z) <= volume.halfZ
  );
}

function distSq(a: Vec3, b: Vec3): number {
  return (a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2;
}

export function observeEntity(ctx: ObserveContext, entity: Entity): EntityObservation {
  const self = ctx.bot.entity.position;
  const position = toVec3(entity.position);
  const obs: EntityObservation = {
    handle: ctx.handles.handleFor(entity.id),
    type: entityTypeId(ctx.labels, entity),
    position,
    relative: { x: position.x - self.x, y: position.y - self.y, z: position.z - self.z },
    velocity: toVec3(entity.velocity),
    orientation: readOrientation(entity),
    attrs: readEntityAttrs(ctx.labels, entity),
  };
  const dropped = typeof entity.getDroppedItem === "function" ? entity.getDroppedItem() : null;
  return dropped ? { ...obs, carrying: readItemStack(ctx.labels, dropped) } : obs;
}

function observeEntities(
  ctx: ObserveContext,
  volume: LocalVolume,
  cap: number,
): { entities: EntityObservation[]; truncated: boolean } {
  const self = ctx.bot.entity;
  const origin = toVec3(self.position);
  const candidates = Object.values(ctx.bot.entities)
    .filter((e) => e !== self && e.isValid && isInsideVolume(origin, volume, e.position))
    .map((e) => ({ e, d: distSq(origin, e.position) }))
    .sort((a, b) => a.d - b.d);
  return {
    entities: candidates.slice(0, cap).map(({ e }) => observeEntity(ctx, e)),
    truncated: candidates.length > cap,
  };
}

export function observeBlock(ctx: ObserveContext, block: Block): BlockObservation {
  const attrs = readBlockAttrs(ctx.labels, block);
  const obs: BlockObservation = {
    pos: toVec3(block.position),
    type: ctx.labels.mint("block", block.name),
  };
  return attrs.length > 0 ? { ...obs, attrs } : obs;
}

function isExposed(bot: Bot, pos: MfVec3): boolean {
  for (const [dx, dy, dz] of NEIGHBOUR_OFFSETS) {
    const neighbour = bot.blockAt(pos.offset(dx, dy, dz));
    if (neighbour !== null && isEmptyBlock(neighbour)) return true;
  }
  return false;
}

function observeBlocks(
  ctx: ObserveContext,
  volume: LocalVolume,
  cap: number,
): { blocks: BlockObservation[]; truncated: boolean } {
  const origin = ctx.bot.entity.position.floored();
  const found: { block: Block; d: number }[] = [];
  const cursor = new MfVec3(0, 0, 0);
  for (let dx = -volume.halfX; dx <= volume.halfX; dx++) {
    for (let dy = -volume.halfY; dy <= volume.halfY; dy++) {
      for (let dz = -volume.halfZ; dz <= volume.halfZ; dz++) {
        cursor.set(origin.x + dx, origin.y + dy, origin.z + dz);
        const block = ctx.bot.blockAt(cursor);
        if (block === null || isEmptyBlock(block) || !isExposed(ctx.bot, cursor)) continue;
        found.push({ block, d: dx * dx + dy * dy + dz * dz });
      }
    }
  }
  found.sort((a, b) => a.d - b.d);
  return {
    blocks: found.slice(0, cap).map(({ block }) => observeBlock(ctx, block)),
    truncated: found.length > cap,
  };
}

function observeSelf(ctx: ObserveContext): SelfState {
  const { bot, labels } = ctx;
  const self = bot.entity;
  return {
    position: toVec3(self.position),
    orientation: readOrientation(self),
    velocity: toVec3(self.velocity),
    stats: readVitals(labels, bot),
    attrs: readSelfAttrs(labels, bot),
    held: bot.heldItem ? readItemStack(labels, bot.heldItem) : null,
    equipment: readEquipment(labels, bot),
  };
}

function observeInventory(ctx: ObserveContext): InventoryState {
  const slots: InventorySlot[] = [];
  for (let own = 0; own < INVENTORY_CAPACITY; own++) {
    const item = ctx.bot.inventory.slots[own + INVENTORY_WINDOW_OFFSET];
    if (item) slots.push({ slot: own, stack: readItemStack(ctx.labels, item) });
  }
  return {
    capacity: INVENTORY_CAPACITY,
    slots,
    // Hotbar is the last 9 own slots (window 36..44).
    activeSlot: INVENTORY_CAPACITY - 9 + ctx.bot.quickBarSlot,
  };
}

function observeHud(ctx: ObserveContext): HudState {
  const timeOfDay = ctx.bot.time.timeOfDay;
  return {
    dayPhase: (((timeOfDay % 24000) + 24000) % 24000) / 24000,
    effects: readEffects(ctx.labels, ctx.bot),
    // Containers and combine surfaces arrive with the P1 inventory actions.
    container: null,
    combine: null,
  };
}

export function buildSnapshot(ctx: ObserveContext, query: ObservationQuery = {}): Snapshot {
  const volume = clampVolume(query.volume);
  const maxEntities = clampCap(query.maxEntities, OBSERVATION_LIMITS.maxEntities);
  const maxBlocks = clampCap(query.maxBlocks, OBSERVATION_LIMITS.maxBlocks);
  const entities = observeEntities(ctx, volume, maxEntities);
  const blocks =
    query.includeBlocks === false
      ? { blocks: [], truncated: false }
      : observeBlocks(ctx, volume, maxBlocks);
  const bounds: ObservationBounds = {
    volume,
    maxEntities,
    maxBlocks,
    entitiesTruncated: entities.truncated,
    blocksTruncated: blocks.truncated,
  };
  return {
    tick: ctx.tick,
    capturedAt: Date.now(),
    self: observeSelf(ctx),
    entities: entities.entities,
    blocks: blocks.blocks,
    inventory: observeInventory(ctx),
    hud: observeHud(ctx),
    // Structured teaching (advancement toasts, recipe-book unlocks) is P1 string-channel work.
    teaching: [],
    bounds,
  };
}
