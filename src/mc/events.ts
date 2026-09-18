/**
 * Bot events → `AdapterEvent`s. One `EventBridge` per adapter; it re-binds to each new bot the
 * session produces and owns the monotonic tick counter (one per physics tick of the current
 * body).
 *
 * Coalescing: vitals are compared against the last emitted reading and flushed once per physics
 * tick, so a burst of health packets in one tick yields one `stat_changed` per stat. A downward
 * health step additionally emits `damaged`, attributed from the most recent `damage_event` packet
 * (1.20.2+: source type + cause entity). With no attacking entity the source is the block the
 * body is IN CONTACT with (the voxel at its feet, else at its head) when there is one — that is
 * what lets memory tag `block_142` as harmful without anyone naming lava — or `unattributed`.
 *
 * Every event passes the string audit (`string-filter.ts`) on its way out; a leak is logged,
 * loudly, once per distinct string.
 *
 * Listeners are called synchronously and must be fast; a throwing listener is logged, never fatal.
 */

import type { Bot } from "mineflayer";
import type { Block } from "prismarine-block";
import type { Entity } from "prismarine-entity";
import type { Item } from "prismarine-item";

import type { AdapterEvent, DamageSource, EventListener, Unsubscribe } from "../adapter/events.js";
import type { LocalVolume } from "../adapter/geometry.js";
import type { CauseId, StatId, StatReading } from "../adapter/ids.js";
import type { LabelMinter } from "../adapter/labels.js";
import { damageTypeName } from "./damage-types.js";
import type { EntityHandles } from "./handles.js";
import { OBSERVATION_LIMITS, isInsideVolume } from "./observe.js";
import {
  INVENTORY_CAPACITY,
  INVENTORY_WINDOW_OFFSET,
  entityTypeId,
  isEmptyBlock,
  readVitals,
  toVec3,
} from "./perception.js";
import { findRawStrings } from "./string-filter.js";

interface DamagePacket {
  entityId: number;
  sourceTypeId: number;
  sourceCauseId: number;
  sourceDirectId: number;
}

interface LastDamage {
  readonly tick: number;
  readonly cause: CauseId;
  readonly source: DamageSource;
}

/** Only block changes within this box of the self are reported, to bound the event rate. */
const BLOCK_EVENT_VOLUME: LocalVolume = OBSERVATION_LIMITS.maxVolume;

export class EventBridge {
  private readonly listeners = new Set<EventListener>();
  private tickCount = 0;
  private lastVitals = new Map<StatId, number>();
  private vitalsDirty = false;
  private lastDamage: LastDamage | null = null;
  private readonly deadEntities = new Set<number>();
  private readonly reportedLeaks = new Set<string>();
  private bot: Bot | null = null;
  private handles: EntityHandles | null = null;

  constructor(
    private readonly labels: () => LabelMinter,
    private readonly log: (line: string) => void,
  ) {}

  get tick(): number {
    return this.tickCount;
  }

  subscribe(listener: EventListener): Unsubscribe {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  emit(event: AdapterEvent): void {
    for (const leak of findRawStrings(event)) {
      if (this.reportedLeaks.has(leak)) continue;
      this.reportedLeaks.add(leak);
      this.log(`STRING LEAK in ${event.kind} event: ${leak}`);
    }
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch (error) {
        this.log(`event listener threw on ${event.kind}: ${(error as Error).message}`);
      }
    }
  }

  /** Bind to a freshly spawned bot. Previous bindings die with the previous bot object. */
  attach(bot: Bot, handles: EntityHandles): void {
    this.bot = bot;
    this.handles = handles;
    this.lastVitals = new Map(readVitals(this.labels(), bot).map((s) => [s.id, s.value]));
    this.deadEntities.clear();
    this.lastDamage = null;

    bot.on("physicsTick", () => {
      if (this.bot !== bot) return;
      this.tickCount += 1;
      if (this.vitalsDirty) this.flushVitals(bot);
    });
    bot.on("health", () => {
      if (this.bot === bot) this.vitalsDirty = true;
    });
    bot.on("breath", () => {
      if (this.bot === bot) this.vitalsDirty = true;
    });
    bot._client.on("damage_event", (packet: DamagePacket) => {
      if (this.bot === bot && packet.entityId === bot.entity.id) this.recordDamage(bot, packet);
    });
    bot.on("entitySpawn", (entity) => {
      if (this.bot === bot) this.onEntitySpawn(bot, entity);
    });
    bot.on("entityDead", (entity) => {
      if (this.bot === bot) this.deadEntities.add(entity.id);
    });
    bot.on("entityGone", (entity) => {
      if (this.bot === bot) this.onEntityGone(entity);
    });
    bot.on("blockUpdate", (oldBlock, newBlock) => {
      if (this.bot === bot) this.onBlockUpdate(bot, oldBlock, newBlock);
    });
    bot.inventory.on("updateSlot", (slot, oldItem, newItem) => {
      if (this.bot === bot) this.onInventorySlot(slot, oldItem, newItem);
    });
  }

  detach(): void {
    this.bot = null;
    this.handles = null;
  }

  /** The `died` event needs the attributed cause and the vitals at death; the session says when. */
  emitDied(bot: Bot): void {
    const last = this.lastDamage;
    const stats = readVitals(this.labels(), bot);
    this.emit({
      kind: "died",
      tick: this.tickCount,
      position: toVec3(bot.entity.position),
      cause: last?.cause ?? null,
      source: last?.source ?? { kind: "unattributed" },
      statsAtDeath: stats,
    });
  }

  private flushVitals(bot: Bot): void {
    this.vitalsDirty = false;
    const health = this.labels().mint("stat", "health");
    for (const reading of readVitals(this.labels(), bot)) {
      const previous = this.lastVitals.get(reading.id);
      if (previous === reading.value) continue;
      this.lastVitals.set(reading.id, reading.value);
      if (reading.id === health && previous !== undefined && reading.value < previous) {
        const recent = this.lastDamage && this.tickCount - this.lastDamage.tick <= 2;
        this.emit({
          kind: "damaged",
          tick: this.tickCount,
          stat: reading.id,
          delta: reading.value - previous,
          cause: recent ? this.lastDamage!.cause : null,
          source: recent ? this.lastDamage!.source : { kind: "unattributed" },
        });
      }
      const stat: StatReading = reading;
      this.emit({ kind: "stat_changed", tick: this.tickCount, stat });
    }
  }

  private recordDamage(bot: Bot, packet: DamagePacket): void {
    // The real key behind the opaque cause is the damage type's readable NAME (lava/fall/mob_attack),
    // resolved from the registry the server sent at login, so the privileged reverse view reads
    // plainly. The AGENT still only ever sees `cause_N`. An unresolved id (modded type, or a capture
    // that missed) falls back to the numeric form.
    const name = damageTypeName(bot, packet.sourceTypeId);
    const cause = this.labels().mint("cause", name ?? `damage_type:${packet.sourceTypeId}`);
    // Protocol: `sourceCauseId` is the entity id PLUS ONE, 0 = no entity (an off-by-one that P0
    // got wrong, which mis-attributed hits to unrelated entities — docs/GOTCHAS.md).
    const causeEntityId = packet.sourceCauseId - 1;
    const attacker = causeEntityId >= 0 ? bot.entities[causeEntityId] : undefined;
    const source: DamageSource =
      attacker && this.handles
        ? {
            kind: "entity",
            handle: this.handles.handleFor(attacker.id),
            type: entityTypeId(this.labels(), attacker),
          }
        : (this.contactBlockSource(bot) ?? { kind: "unattributed" });
    this.lastDamage = { tick: this.tickCount, cause, source };
  }

  /**
   * The non-empty voxel the body occupies, as a damage source. Of the feet and head voxels, a
   * SOLID one wins (being inside a wall is the more plausible contact than the liquid or plant
   * around the feet); otherwise the feet. Found live: lava that turned to obsidian around the
   * body was first attributed to the water at its feet.
   */
  private contactBlockSource(bot: Bot): DamageSource | null {
    const feet = bot.entity.position.floored();
    const occupied = [feet, feet.offset(0, 1, 0)]
      .map((pos) => bot.blockAt(pos))
      .filter((block): block is Block => block !== null && !isEmptyBlock(block));
    const block = occupied.find((b) => b.boundingBox === "block") ?? occupied[0];
    if (!block) return null;
    return {
      kind: "block",
      pos: toVec3(block.position),
      type: this.labels().mint("block", block.name),
    };
  }

  private onInventorySlot(windowSlot: number, oldItem: Item | null, newItem: Item | null): void {
    const own = windowSlot - INVENTORY_WINDOW_OFFSET;
    if (own < 0 || own >= INVENTORY_CAPACITY) return;
    const labels = this.labels();
    if (oldItem && newItem && oldItem.type === newItem.type) {
      const delta = newItem.count - oldItem.count;
      if (delta !== 0) {
        this.emit({
          kind: "inventory_changed",
          tick: this.tickCount,
          item: labels.mint("item", newItem.name),
          delta,
        });
      }
      return;
    }
    if (oldItem) {
      this.emit({
        kind: "inventory_changed",
        tick: this.tickCount,
        item: labels.mint("item", oldItem.name),
        delta: -oldItem.count,
      });
    }
    if (newItem) {
      this.emit({
        kind: "inventory_changed",
        tick: this.tickCount,
        item: labels.mint("item", newItem.name),
        delta: newItem.count,
      });
    }
  }

  private onEntitySpawn(bot: Bot, entity: Entity): void {
    if (!this.handles || entity === bot.entity) return;
    this.emit({
      kind: "entity_appeared",
      tick: this.tickCount,
      handle: this.handles.handleFor(entity.id),
      type: entityTypeId(this.labels(), entity),
      position: toVec3(entity.position),
    });
  }

  private onEntityGone(entity: Entity): void {
    if (!this.handles) return;
    const removed = this.deadEntities.delete(entity.id);
    this.emit({
      kind: "entity_left",
      tick: this.tickCount,
      handle: this.handles.handleFor(entity.id),
      reason: removed ? "removed" : "out_of_range",
    });
  }

  private onBlockUpdate(bot: Bot, oldBlock: Block | null, newBlock: Block | null): void {
    const block = newBlock ?? oldBlock;
    if (!block || !isInsideVolume(toVec3(bot.entity.position), BLOCK_EVENT_VOLUME, block.position))
      return;
    const from = isEmptyBlock(oldBlock) ? null : this.labels().mint("block", oldBlock!.name);
    const to = isEmptyBlock(newBlock) ? null : this.labels().mint("block", newBlock!.name);
    if (from === to) return;
    this.emit({
      kind: "block_changed",
      tick: this.tickCount,
      pos: toVec3(block.position),
      from,
      to,
    });
  }
}
