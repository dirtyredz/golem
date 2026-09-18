/**
 * The relabeling table — forward direction only. IMPLEMENTATION-SIDE; never agent-facing.
 *
 * `src/mc/` (and later the in-engine harness client) holds a `LabelMinter` and calls `mint` on
 * every real name before it appears in a snapshot, event, or result. The agent must never hold a
 * minter: `mint(kind, realKey)` takes a real name as input, so a caller that can guess names can
 * probe the mapping. That is why this file is excluded from the agent-facing barrel and why the
 * lint rule in `.oxlintrc.json` forbids the agent layers from importing it.
 *
 * Minting scheme (decided; see docs/ADAPTER.md):
 * - Keyed by `(kind, realKey)`, where `realKey` is the game's canonical identifier for the type.
 * - On first sight of a key, the next number is drawn from a seeded shuffle of `[1, space]` —
 *   NOT a first-seen counter (which would leak commonality: the things seen first are the common
 *   ones) and NOT the game's own numeric id.
 * - Append-only and persisted per world under `data/runtime/<worldId>/`, so the mapping survives
 *   death and process restart and is reproducible from (seed, first-seen sequence).
 * - A different world gets a different seed and an empty table.
 */

import type { OpaqueId, OpaqueKind } from "./ids.js";

/** The game's canonical, un-relabeled identifier for one type. Only `mc/`, `probe/`, `watch/` see this. */
export interface RealKey {
  readonly kind: OpaqueKind;
  /** Canonical name in the game's own namespace (whatever that game uses). */
  readonly key: string;
}

export interface LabelMinter {
  /** Identity of the world this table belongs to. */
  readonly worldId: string;
  /** Return the stable opaque id for a real key, minting one on first sight. */
  mint<K extends OpaqueKind>(kind: K, key: string): `${K}_${number}`;
  /** Flush any newly minted entries. Called before every ratchet mutation (see GOTCHAS). */
  persist(): Promise<void>;
}

/** One persisted row. The on-disk form is a JSON array of these plus the seed. */
export interface LabelEntry {
  readonly kind: OpaqueKind;
  readonly key: string;
  readonly id: OpaqueId;
  /** Order of first sight, kept for reproducibility audits; never exposed to the agent. */
  readonly ordinal: number;
}

export interface LabelTableFile {
  readonly worldId: string;
  readonly seed: string;
  /** Size of the number space the shuffle draws from. */
  readonly space: number;
  readonly entries: readonly LabelEntry[];
}
