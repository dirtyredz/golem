/**
 * World and hand manipulation: `break`, `place`, `interact`, `use_held`, `select`. Each is one
 * Mineflayer call wrapped in the contract's range and target checks; the dispatcher (`actions.ts`)
 * owns serialization, cancellation, and the observed-effects window.
 *
 * Reach is the game's: a target further than `REACH` voxels resolves `out_of_range` before any
 * packet is sent. Whether anything happened is for the effects list to say, never this file.
 */

import type { Bot } from "mineflayer";
import type { Block } from "prismarine-block";
import type { Entity } from "prismarine-entity";
import { Vec3 as MfVec3 } from "vec3";

import type { InteractTarget } from "../../adapter/actions.js";
import type { BlockFace, Vec3 } from "../../adapter/geometry.js";
import { Failed, sleep, type CancelSignal } from "./cancel.js";
import { INVENTORY_CAPACITY, INVENTORY_WINDOW_OFFSET, isEmptyBlock } from "../perception.js";

/** Voxels the body can act on from where it stands. */
const REACH = 4.5;
/** How long `use_held` holds the use button when the caller does not say. */
const DEFAULT_USE_HOLD_MS = 2_000;
/** Own inventory slots that are on the hotbar (the last nine). */
const HOTBAR_FIRST_SLOT = INVENTORY_CAPACITY - 9;

const FACE_VECTORS: Readonly<Record<BlockFace, MfVec3>> = {
  "+x": new MfVec3(1, 0, 0),
  "-x": new MfVec3(-1, 0, 0),
  "+y": new MfVec3(0, 1, 0),
  "-y": new MfVec3(0, -1, 0),
  "+z": new MfVec3(0, 0, 1),
  "-z": new MfVec3(0, 0, -1),
};

function requireBlock(bot: Bot, pos: Vec3): Block {
  const block = bot.blockAt(new MfVec3(pos.x, pos.y, pos.z));
  if (isEmptyBlock(block)) throw new Failed("no_such_target");
  const centre = block!.position.offset(0.5, 0.5, 0.5);
  if (bot.entity.position.offset(0, 1.6, 0).distanceTo(centre) > REACH) {
    throw new Failed("out_of_range");
  }
  return block!;
}

function requireEntityInReach(bot: Bot, entity: Entity): void {
  if (bot.entity.position.distanceTo(entity.position) > REACH) throw new Failed("out_of_range");
}

export async function breakBlock(bot: Bot, pos: Vec3, signal: CancelSignal): Promise<void> {
  const block = requireBlock(bot, pos);
  if (!bot.canDigBlock(block)) throw new Failed("blocked");
  const watchdog = setInterval(() => {
    if (signal.cancelled()) bot.stopDigging();
  }, 100);
  try {
    await bot.dig(block, true);
  } catch {
    const c = signal.cancelled();
    if (c) throw c;
    throw new Failed("blocked");
  } finally {
    clearInterval(watchdog);
  }
}

/** Make an own-inventory slot the active hand (hotbar slots switch; others are moved into it). */
export async function selectSlot(bot: Bot, own: number): Promise<void> {
  if (!Number.isInteger(own) || own < 0 || own >= INVENTORY_CAPACITY) {
    throw new Failed("no_such_target");
  }
  if (own >= HOTBAR_FIRST_SLOT) {
    bot.setQuickBarSlot(own - HOTBAR_FIRST_SLOT);
    return;
  }
  const item = bot.inventory.slots[own + INVENTORY_WINDOW_OFFSET];
  if (!item) throw new Failed("nothing_happened");
  try {
    await bot.equip(item, "hand");
  } catch {
    throw new Failed("blocked");
  }
}

export async function placeBlock(
  bot: Bot,
  pos: Vec3,
  face: BlockFace,
  slot: number | undefined,
): Promise<void> {
  const reference = requireBlock(bot, pos);
  if (slot !== undefined) await selectSlot(bot, slot);
  if (!bot.heldItem) throw new Failed("blocked");
  try {
    await bot.placeBlock(reference, FACE_VECTORS[face]);
  } catch {
    throw new Failed("blocked");
  }
}

export async function interact(
  bot: Bot,
  target: InteractTarget,
  resolveEntity: (handle: InteractTarget & { kind: "entity" }) => Entity,
): Promise<void> {
  try {
    if (target.kind === "block") {
      const block = requireBlock(bot, target.pos);
      await bot.activateBlock(block, target.face ? FACE_VECTORS[target.face] : undefined);
    } else {
      const entity = resolveEntity(target);
      requireEntityInReach(bot, entity);
      await bot.activateEntity(entity);
    }
  } catch (error) {
    if (error instanceof Failed) throw error;
    throw new Failed("blocked");
  }
}

export async function useHeld(
  bot: Bot,
  durationMs: number | undefined,
  signal: CancelSignal,
): Promise<void> {
  if (!bot.heldItem) throw new Failed("blocked");
  bot.activateItem();
  try {
    await sleep(durationMs ?? DEFAULT_USE_HOLD_MS, signal);
  } finally {
    bot.deactivateItem();
  }
}
