/**
 * The REAL ground-truth view: the persisted label table's reverse face
 * (`<dataDir>/<worldId>/labels.json`, `src/adapter/label-table.ts`), which the dashboard is a
 * sanctioned privileged consumer of (ADR-016 fork 4; the `.oxlintrc.json` un-relabel ban covers the
 * agent layers, not `src/dashboard/`). The view is READ here and rendered to a human — the dashboard
 * only resolves ids, never mints, and never persists (pure reader).
 *
 * A missing table (fresh world, no George run) opens as an empty view — `openLabelTable` builds one
 * in-memory with no entries and we never persist it, so opaque ids simply render un-resolved. A
 * malformed or foreign table degrades to the same empty view rather than crashing the server.
 */

import type { GroundTruthView } from "../../adapter/groundtruth.js";
import { openLabelTable } from "../../adapter/label-table.js";

function emptyView(worldId: string): GroundTruthView {
  return {
    worldId,
    resolve: () => undefined,
    entries: () => [],
    unrelabel: (text) => text,
  };
}

export async function loadGroundTruthView(
  dataDir: string,
  worldId: string,
  log: (line: string) => void = () => {},
): Promise<GroundTruthView> {
  try {
    const { view } = await openLabelTable({ dataDir, worldId });
    return view;
  } catch (error) {
    log(
      `label table for world ${worldId} unreadable, using empty view: ${(error as Error).message}`,
    );
    return emptyView(worldId);
  }
}
