/**
 * What the Minecraft body declares it can do — only what is actually implemented. An action
 * absent from `actions` still resolves through `act()` with `failed / unsupported`; it is just
 * not advertised.
 *
 * Stats are opaque `stat_N` with bounds only; nothing here says which one is life (ADR-017).
 * `teaching.text` is off: this is the calibration rig (docs/GOTCHAS.md).
 */

import { randomUUID } from "node:crypto";

import type { ActionKind } from "../adapter/actions.js";
import type { CapabilityDeclaration } from "../adapter/capabilities.js";
import type { EventKind } from "../adapter/events.js";
import type { LabelMinter } from "../adapter/labels.js";
import { OBSERVATION_LIMITS } from "./observe.js";
import { EQUIPMENT_SLOTS, INVENTORY_CAPACITY, VITALS, equipSlotId, statId } from "./perception.js";

/** P0 locomotion + P1 combat and manipulation. Still unsupported: the container / combine set. */
export const SUPPORTED_ACTIONS: readonly ActionKind[] = [
  "navigate",
  "move",
  "look",
  "wait",
  "stop",
  "respawn",
  "attack",
  "break",
  "place",
  "interact",
  "use_held",
  "select",
];

export const SUPPORTED_EVENTS: readonly EventKind[] = [
  "damaged",
  "stat_changed",
  "entity_appeared",
  "entity_left",
  "block_changed",
  "inventory_changed",
  "action_result",
  "died",
  "respawned",
  "session",
];

export const TICK_RATE = 20;

export function declareCapabilities(labels: LabelMinter): CapabilityDeclaration {
  return {
    contractVersion: 1,
    sessionId: randomUUID(),
    actions: SUPPORTED_ACTIONS,
    events: SUPPORTED_EVENTS,
    observation: {
      defaultVolume: OBSERVATION_LIMITS.defaultVolume,
      maxVolume: OBSERVATION_LIMITS.maxVolume,
      maxEntities: OBSERVATION_LIMITS.maxEntities,
      maxBlocks: OBSERVATION_LIMITS.maxBlocks,
      light: false,
      dayPhase: true,
      inspect: true,
    },
    stats: VITALS.map((v) => ({ id: statId(labels, v.key), min: v.min, max: v.max })),
    equipSlots: EQUIPMENT_SLOTS.map((s) => equipSlotId(labels, s.key)),
    inventoryCapacity: INVENTORY_CAPACITY,
    teaching: { structured: false, text: false },
    respawn: true,
    tickRate: TICK_RATE,
  };
}
