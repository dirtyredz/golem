/**
 * A `GroundTruthView` backed by an in-memory table — the dashboard's stand-in until the live
 * label table (`data/runtime/<worldId>/`) is wired (docs/BACKLOG.md). Implements the adapter's
 * privileged interface exactly, so swapping in the real reverse view is a one-line change in
 * `src/dashboard/server/main.ts`.
 *
 * Privileged import (ADR-016 fork 4): `src/dashboard/` is a sanctioned un-relabel consumer.
 * The view is read here and rendered to a human; it never flows back toward the agent.
 */

import type { GroundTruthView } from "../../adapter/groundtruth.js";
import type { OpaqueId, OpaqueKind } from "../../adapter/index.js";
import type { RealKey } from "../../adapter/labels.js";
import { OPAQUE_ID_PATTERN } from "./opaque-text.js";

export interface StubLabelRow {
  readonly id: OpaqueId;
  readonly real: string;
}

function kindOf(id: OpaqueId): OpaqueKind {
  return id.slice(0, id.indexOf("_")) as OpaqueKind;
}

export function createStubGroundTruth(
  worldId: string,
  rows: readonly StubLabelRow[],
): GroundTruthView {
  const table = new Map<OpaqueId, RealKey>();
  for (const row of rows) table.set(row.id, { kind: kindOf(row.id), key: row.real });

  return {
    worldId,
    resolve(id) {
      return table.get(id);
    },
    entries() {
      return [...table.entries()].map(([id, real]) => ({ id, real }));
    },
    unrelabel(text) {
      return text.replace(OPAQUE_ID_PATTERN, (id) => {
        const real = table.get(id as OpaqueId);
        return real ? `<${real.key}>` : id;
      });
    },
  };
}
