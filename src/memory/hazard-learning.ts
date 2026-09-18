/**
 * Event → tag correlation: how the agent EARNS a hazard tag from its own experience.
 *
 * - `damaged` attributed to a block → that block type is `harmful-contact` (path penalty).
 * - `died` attributed to a block → that block type is `lethal-contact` (impassable). "First lava
 *   death is its last" is this line plus the cost-table push in the reflex layer.
 * - `damaged` attributed to an entity → that entity type is a `threat` (avoid / engage).
 *
 * Nothing here knows what a block or entity is. An unattributed hit teaches nothing — an honest
 * gap: what the body cannot attribute (a fall, an explosion out of view) stays unlearned rather
 * than being guessed at, because a wrong tag on the ground under the agent's feet would make the
 * ground impassable.
 *
 * Evidence rule for `lethal-contact`: the block must already have hurt the agent on an EARLIER
 * tick than the death. A block that "killed" the agent without ever hurting it first (the plant
 * it happened to stand in when something else landed the fatal blow) is not proven lethal; it
 * gets `harmful-contact` (a penalty) and the next encounter decides. Lava hurts several times
 * before it kills, so the first lava death still tags it lethal.
 */

import type { AdapterEvent } from "../adapter/index.js";
import type { TagStore } from "./tags.js";

/** Apply what one event teaches. Returns the tags it added or reinforced (for logging). */
export function learnFromEvent(event: AdapterEvent, tags: TagStore): readonly string[] {
  switch (event.kind) {
    case "damaged": {
      if (event.source.kind === "block") {
        tags.tag(event.source.type, "harmful-contact", event.tick);
        return [`${event.source.type}:harmful-contact`];
      }
      if (event.source.kind === "entity") {
        tags.tag(event.source.type, "threat", event.tick);
        return [`${event.source.type}:threat`];
      }
      return [];
    }
    case "died": {
      if (event.source.kind === "block") {
        const { type } = event.source;
        const prior = tags.evidence(type, "harmful-contact");
        if (prior && prior.firstTick < event.tick) {
          tags.tag(type, "lethal-contact", event.tick);
          return [`${type}:lethal-contact`];
        }
        tags.tag(type, "harmful-contact", event.tick);
        return [`${type}:harmful-contact`];
      }
      if (event.source.kind === "entity") {
        tags.tag(event.source.type, "threat", event.tick);
        return [`${event.source.type}:threat`];
      }
      return [];
    }
    default:
      return [];
  }
}
