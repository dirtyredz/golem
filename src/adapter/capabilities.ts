/**
 * Capability negotiation — what THIS implementation can do, declared once at session start so the
 * layers above query instead of assume. The same contract has to fit a voxel sandbox with crafting
 * and a game with none; the declaration is where they differ.
 *
 * The declaration is agent-facing, so it names nothing: no game id, no version string. The
 * only identity it carries is the opaque `sessionId`.
 */

import type { ActionKind } from "./actions.js";
import type { EventKind } from "./events.js";
import type { LocalVolume } from "./geometry.js";
import type { EquipSlotId, StatId } from "./ids.js";

/**
 * A vital the game shows on screen, as an opaque `stat_N` with its bounds. Nothing here says which
 * one is health/life: mortality is DISCOVERED, not declared (ADR-017) — the agent learns which stat
 * depleting predicts death by correlating stat readings with the `died` event.
 */
export interface StatDeclaration {
  readonly id: StatId;
  readonly min: number;
  readonly max: number;
}

export interface ObservationCapabilities {
  readonly defaultVolume: LocalVolume;
  readonly maxVolume: LocalVolume;
  readonly maxEntities: number;
  readonly maxBlocks: number;
  /** Whether `self.light` is populated. */
  readonly light: boolean;
  /** Whether `hud.dayPhase` is populated. */
  readonly dayPhase: boolean;
  /** Whether `inspect` is available. */
  readonly inspect: boolean;
}

export interface TeachingCapabilities {
  /** Structured teaching items are emitted at all. */
  readonly structured: boolean;
  /** Filtered free text rides along on teaching items. Off on the calibration rig. */
  readonly text: boolean;
}

export interface CapabilityDeclaration {
  /** Bump when the contract's shape changes incompatibly. */
  readonly contractVersion: 1;
  /** Opaque per-run identity, for the outcome log. Not derived from any game name. */
  readonly sessionId: string;
  readonly actions: readonly ActionKind[];
  readonly events: readonly EventKind[];
  readonly observation: ObservationCapabilities;
  readonly stats: readonly StatDeclaration[];
  readonly equipSlots: readonly EquipSlotId[];
  readonly inventoryCapacity: number;
  readonly teaching: TeachingCapabilities;
  /** Death is reversible via `respawn`. When false the ratchet cannot use death as a reset (ADR-003). */
  readonly respawn: boolean;
  /** Ticks per second, so durations and tick deltas can be related. */
  readonly tickRate: number;
}
