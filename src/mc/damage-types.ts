/**
 * The login-time `minecraft:damage_type` registry, captured so the PRIVILEGED ground-truth view can
 * name a hit/death cause (`lava`, `fall`, `mob_attack`, `explosion`) instead of a bare registry
 * index. `damage_event.sourceTypeId` is an index into that registry — a number that is meaningless
 * in the dual opaque↔real dashboard view unless resolved back to its name.
 *
 * Clean-room note: this changes only the REAL KEY behind an opaque `cause_N` (what `events.ts` mints
 * it under). The agent still receives the opaque id and nothing else; only probe / watch / dashboard
 * ever resolve it. No name reaches an agent layer.
 *
 * Timing: the `registry_data` packets arrive in the configuration phase, ahead of the play login and
 * long before the body spawns — so the capture must bind at bot creation (`session.ts`), NOT in the
 * post-spawn `EventBridge.attach`, which would miss them. A `WeakMap` keyed by the bot keeps the
 * table per-body: a reconnect makes a fresh bot, captures again, and the dead bot's map is collected.
 */

import type { Bot } from "mineflayer";

/** The segmented (1.20.5+) `registry_data` packet: one registry, entries indexed by registry id. */
interface RegistryDataPacket {
  readonly id?: unknown;
  readonly entries?: unknown;
}

const DAMAGE_TYPE_REGISTRY = "minecraft:damage_type";
const NAMESPACE_PREFIX = /^minecraft:/;

const damageTypesByBot = new WeakMap<Bot, Map<number, string>>();

/**
 * Bind to a freshly created bot and record its damage-type registry. Call once per bot at creation,
 * before spawn. Never throws into the caller; a malformed packet simply leaves the table unset and
 * `damageTypeName` falls back to the numeric form.
 */
export function captureDamageTypes(bot: Bot): void {
  bot._client.on("registry_data", (packet: RegistryDataPacket) => {
    if (packet.id !== DAMAGE_TYPE_REGISTRY || !Array.isArray(packet.entries)) return;
    const table = new Map<number, string>();
    packet.entries.forEach((entry, index) => {
      const key = (entry as { key?: unknown }).key;
      if (typeof key === "string") table.set(index, key.replace(NAMESPACE_PREFIX, ""));
    });
    damageTypesByBot.set(bot, table);
  });
}

/** The readable damage-type name for a `damage_event` source-type id, or undefined if unresolved. */
export function damageTypeName(bot: Bot, id: number): string | undefined {
  return damageTypesByBot.get(bot)?.get(id);
}
