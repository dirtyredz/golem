/**
 * The pathfinder's movement-cost table, and where the agent's learned hazards land in it
 * (ADR-005, ADR-020). One `NavigationTable` per adapter; it builds a `Movements` for every
 * (re)connected bot and re-applies the current `NavigationCosts` to it.
 *
 * Deliberately NO built-in hazard avoidance: `mineflayer-pathfinder` ships `blocksToAvoid`
 * pre-loaded with fire, cobweb, and lava — a hand-coded Minecraft instinct the agent would be
 * spared from learning. It is CLEARED here (see `src/mc/README.md` instinct list, still empty),
 * so the first lava death happens; the agent's own `lethal-contact` tag is what makes it the last.
 *
 * The same table is handed to `mineflayer-pvp`, which otherwise installs its own default
 * `Movements` (lava-avoiding, digging allowed) on every `attack()`.
 *
 * Opaque → real happens HERE, through the label table's reverse view, which the body is entitled
 * to hold (it minted the ids). Nothing above the adapter ever sees the real key.
 */

import type { Bot } from "mineflayer";
import pathfinderPlugin from "mineflayer-pathfinder";

import type { BlockTypeId } from "../../adapter/ids.js";
import { EMPTY_NAVIGATION_COSTS, type NavigationCosts } from "../../adapter/navigation.js";

const { Movements } = pathfinderPlugin;
type MovementsInstance = InstanceType<typeof Movements>;

/** Pathfinder treats a step cost ≥ 100 as "cannot move here". */
const IMPASSABLE_COST = 100;

export type ResolveBlockKey = (id: BlockTypeId) => string | undefined;

/** The part of the cost application that needs no bot: opaque ids → registry ids → the sets. */
export interface CostTableTarget {
  readonly blocksToAvoid: Set<number>;
  /** Registry block id → extra step cost. */
  readonly penaltyByType: Map<number, number>;
}

export function applyCosts(
  target: CostTableTarget,
  costs: NavigationCosts,
  resolve: ResolveBlockKey,
  registryIdFor: (key: string) => number | undefined,
): { applied: number; unresolved: number } {
  target.blocksToAvoid.clear();
  target.penaltyByType.clear();
  let applied = 0;
  let unresolved = 0;
  const idFor = (type: BlockTypeId): number | undefined => {
    const key = resolve(type);
    return key === undefined ? undefined : registryIdFor(key);
  };
  for (const type of costs.impassable) {
    const id = idFor(type);
    if (id === undefined) unresolved += 1;
    else {
      target.blocksToAvoid.add(id);
      applied += 1;
    }
  }
  for (const { type, cost } of costs.penalties) {
    const id = idFor(type);
    if (id === undefined) unresolved += 1;
    else {
      target.penaltyByType.set(id, Math.min(Math.max(cost, 0), IMPASSABLE_COST - 1));
      applied += 1;
    }
  }
  return { applied, unresolved };
}

export class NavigationTable {
  private costs: NavigationCosts = EMPTY_NAVIGATION_COSTS;
  private movements: MovementsInstance | null = null;
  private bot: Bot | null = null;
  private readonly penaltyByType = new Map<number, number>();

  constructor(
    private readonly resolve: ResolveBlockKey,
    private readonly log: (line: string) => void,
  ) {}

  /** Build the movement table for a freshly spawned bot and install it on pathfinder and pvp. */
  attach(bot: Bot): void {
    const movements = new Movements(bot);
    // Locomotion only: `navigate` never edits the world. Digging and scaffolding are explicit
    // actions (`break` / `place`), never something the pathfinder does on its own.
    movements.canDig = false;
    movements.scafoldingBlocks = [];
    movements.allow1by1towers = false;
    // No instincts: the plugin's default fire/cobweb/lava set is a prior the agent must earn.
    movements.blocksToAvoid.clear();
    movements.exclusionAreasStep.push((block) => this.penaltyByType.get(block.type) ?? 0);
    bot.pathfinder.setMovements(movements);
    bot.pvp.movements = movements;
    this.movements = movements;
    this.bot = bot;
    this.apply();
  }

  set(costs: NavigationCosts): void {
    this.costs = costs;
    this.apply();
  }

  get current(): NavigationCosts {
    return this.costs;
  }

  private apply(): void {
    const { movements, bot } = this;
    if (!movements || !bot) return;
    const { applied, unresolved } = applyCosts(
      { blocksToAvoid: movements.blocksToAvoid, penaltyByType: this.penaltyByType },
      this.costs,
      this.resolve,
      (key) => bot.registry.blocksByName[key]?.id,
    );
    this.log(
      `navigation costs applied: ${applied} block types${unresolved > 0 ? `, ${unresolved} unresolved` : ""}`,
    );
  }
}
