/**
 * Mineflayer implementation of the adapter contract — SIGNATURE STUB ONLY.
 *
 * Exists to pin the shape: `src/mc/` produces an `AdapterBundle` whose `agent` face is a
 * `GameAdapter` and whose `groundTruth` face is handed only to probe/watch. Every method throws
 * until ROADMAP P0 lands. No Mineflayer import yet, on purpose — the contract is what is being
 * reviewed.
 */

import type { GameAdapter, InspectTarget } from "../adapter/adapter.js";
import type { ActionOptions, ActionRequest, ActionResult } from "../adapter/actions.js";
import type { CapabilityDeclaration } from "../adapter/capabilities.js";
import type { EventListener, Unsubscribe } from "../adapter/events.js";
import type { AdapterBundle } from "../adapter/groundtruth.js";
import type { LabelMinter } from "../adapter/labels.js";
import type { Inspection, ObservationQuery, Snapshot } from "../adapter/observation.js";

const NOT_IMPLEMENTED = "mc: adapter not implemented (ROADMAP P0)";

export class MineflayerAdapter implements GameAdapter {
  readonly capabilities: CapabilityDeclaration;

  constructor(
    capabilities: CapabilityDeclaration,
    private readonly labels: LabelMinter,
  ) {
    this.capabilities = capabilities;
    void this.labels;
  }

  observe(_query?: ObservationQuery): Promise<Snapshot> {
    return Promise.reject(new Error(NOT_IMPLEMENTED));
  }

  inspect(_target: InspectTarget): Promise<Inspection> {
    return Promise.reject(new Error(NOT_IMPLEMENTED));
  }

  act(_request: ActionRequest, _options?: ActionOptions): Promise<ActionResult> {
    return Promise.reject(new Error(NOT_IMPLEMENTED));
  }

  subscribe(_listener: EventListener): Unsubscribe {
    throw new Error(NOT_IMPLEMENTED);
  }

  isAlive(): boolean {
    return false;
  }

  close(): Promise<void> {
    return Promise.resolve();
  }
}

/** What `src/index.ts` will call: connect at the pinned version and return both faces. */
export function createMineflayerBundle(): Promise<AdapterBundle> {
  return Promise.reject(new Error(NOT_IMPLEMENTED));
}
