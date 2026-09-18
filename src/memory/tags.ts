/**
 * Learned hazard / affordance tags on opaque ids — the semantic memory the reflex layer reads.
 *
 * A tag is a claim the agent has EARNED about a `block_N` or `entity_N`, from its own events
 * (`hazard-learning.ts`), never from a name: `block_142: lethal-contact` means "I died in contact
 * with this kind of voxel", not "this is lava". The store is the seam between what happened
 * (events, up the stack) and what the body is told to avoid (`NavigationCosts`, down the stack).
 *
 * Opaque ids only. This module has no way to resolve an id and must never be given one.
 */

import type { OpaqueId, Unsubscribe } from "../adapter/index.js";

export type HazardTag =
  /** Contact with this block type has caused damage. */
  | "harmful-contact"
  /** Contact with this block type has caused death. */
  | "lethal-contact"
  /** This entity type has damaged the agent. */
  | "threat";

export interface TagEvidence {
  /** How many separate events supported this tag. */
  readonly count: number;
  readonly firstTick: number;
  readonly lastTick: number;
}

export interface TagRecord {
  readonly id: OpaqueId;
  readonly tag: HazardTag;
  readonly evidence: TagEvidence;
}

/** The read face. The reflex rules and invariants get this and nothing more. */
export interface TagReader {
  has(id: OpaqueId, tag: HazardTag): boolean;
  idsWith(tag: HazardTag): readonly OpaqueId[];
  tagsOf(id: OpaqueId): readonly HazardTag[];
  evidence(id: OpaqueId, tag: HazardTag): TagEvidence | undefined;
}

export type TagChangeListener = (record: TagRecord, newlyAdded: boolean) => void;

export class TagStore implements TagReader {
  private readonly records = new Map<string, TagRecord>();
  private readonly listeners = new Set<TagChangeListener>();

  private static key(id: OpaqueId, tag: HazardTag): string {
    return `${id} ${tag}`;
  }

  /** Add or reinforce a tag. Returns true when the tag is new. Listeners run synchronously. */
  tag(id: OpaqueId, tag: HazardTag, tick: number): boolean {
    const key = TagStore.key(id, tag);
    const existing = this.records.get(key);
    const record: TagRecord = existing
      ? {
          ...existing,
          evidence: {
            count: existing.evidence.count + 1,
            firstTick: existing.evidence.firstTick,
            lastTick: tick,
          },
        }
      : { id, tag, evidence: { count: 1, firstTick: tick, lastTick: tick } };
    this.records.set(key, record);
    for (const listener of this.listeners) listener(record, existing === undefined);
    return existing === undefined;
  }

  has(id: OpaqueId, tag: HazardTag): boolean {
    return this.records.has(TagStore.key(id, tag));
  }

  idsWith(tag: HazardTag): readonly OpaqueId[] {
    const out: OpaqueId[] = [];
    for (const record of this.records.values()) if (record.tag === tag) out.push(record.id);
    return out;
  }

  tagsOf(id: OpaqueId): readonly HazardTag[] {
    const out: HazardTag[] = [];
    for (const record of this.records.values()) if (record.id === id) out.push(record.tag);
    return out;
  }

  evidence(id: OpaqueId, tag: HazardTag): TagEvidence | undefined {
    return this.records.get(TagStore.key(id, tag))?.evidence;
  }

  onChange(listener: TagChangeListener): Unsubscribe {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Every record, for persistence and the dashboard. */
  all(): readonly TagRecord[] {
    return [...this.records.values()];
  }

  /** Rebuild from persisted records (no listeners fire). */
  load(records: readonly TagRecord[]): void {
    for (const record of records) this.records.set(TagStore.key(record.id, record.tag), record);
  }
}
