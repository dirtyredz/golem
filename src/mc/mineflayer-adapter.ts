/**
 * Mineflayer implementation of the adapter contract — the composition of `session` (link),
 * `events` (push), `observe` (pull), `actions` (controls), and the label table.
 *
 * `createMineflayerBundle` connects, derives the world id from the login packet, opens that
 * world's label table, and returns the two faces: `agent` (the `GameAdapter`, handed down the
 * stack) and `groundTruth` (handed only to probe / watch / dashboard). It also exposes `body`, a
 * privileged hook for `src/watch/` to attach the viewer to each (re)connected bot; nothing above
 * the adapter receives it.
 *
 * A reconnect that lands in a different world (the server regenerated) swaps in that world's table
 * so a fresh calibration run never inherits the previous permutation (docs/GOTCHAS.md).
 */

import type { Bot } from "mineflayer";
import { Vec3 as MfVec3 } from "vec3";

import type { GameAdapter, InspectTarget } from "../adapter/adapter.js";
import type { ActionOptions, ActionRequest, ActionResult } from "../adapter/actions.js";
import type { CapabilityDeclaration } from "../adapter/capabilities.js";
import type { EventListener, Unsubscribe } from "../adapter/events.js";
import type { AdapterBundle, GroundTruthView } from "../adapter/groundtruth.js";
import { openLabelTable, type LabelTable } from "../adapter/label-table.js";
import type { LabelMinter } from "../adapter/labels.js";
import type { NavigationCosts } from "../adapter/navigation.js";
import type { Inspection, ObservationQuery, Snapshot } from "../adapter/observation.js";
import { ActionDispatcher } from "./actions/dispatcher.js";
import { NavigationTable, type ResolveBlockKey } from "./actions/navigation.js";
import { declareCapabilities } from "./capabilities.js";
import { loadMcConfig, type McConfig } from "./config.js";
import { EventBridge } from "./events.js";
import { EntityHandles } from "./handles.js";
import { buildSnapshot, observeBlock, observeEntity, type ObserveContext } from "./observe.js";
import {
  isEmptyBlock,
  readBlockAttrs,
  readEntityAttrs,
  readItemStack,
  readVitals,
} from "./perception.js";
import { BotSession } from "./session.js";
import { findRawStrings } from "./string-filter.js";
import { deriveWorldId, type WorldIdentity } from "./world-id.js";

export type Logger = (line: string) => void;

/** Privileged access to the live body for `src/watch/` only. */
export interface BodyAccess {
  /** Called with every bot that spawns in this process (initial connect and each reconnect). */
  onBot(listener: (bot: Bot) => void): () => void;
  current(): Bot | null;
}

export interface MineflayerBundle extends AdapterBundle {
  readonly body: BodyAccess;
  /** The forward minter, for the composition root's shutdown flush only. */
  readonly labels: LabelMinter;
}

class ForwardingGroundTruth implements GroundTruthView {
  constructor(private readonly table: () => LabelTable) {}
  get worldId(): string {
    return this.table().view.worldId;
  }
  resolve: GroundTruthView["resolve"] = (id) => this.table().view.resolve(id);
  entries: GroundTruthView["entries"] = () => this.table().view.entries();
  unrelabel: GroundTruthView["unrelabel"] = (text) => this.table().view.unrelabel(text);
}

class ForwardingMinter implements LabelMinter {
  constructor(private readonly table: () => LabelTable) {}
  get worldId(): string {
    return this.table().minter.worldId;
  }
  mint: LabelMinter["mint"] = (kind, key) => this.table().minter.mint(kind, key);
  persist: LabelMinter["persist"] = () => this.table().minter.persist();
}

export class MineflayerAdapter implements GameAdapter {
  readonly capabilities: CapabilityDeclaration;
  private readonly events: EventBridge;
  private readonly dispatcher: ActionDispatcher;
  private readonly navigation: NavigationTable;
  private readonly reportedLeaks = new Set<string>();
  private handles = new EntityHandles();

  constructor(
    private readonly session: BotSession,
    private readonly labels: LabelMinter,
    resolveBlockKey: ResolveBlockKey,
    private readonly log: Logger,
  ) {
    this.capabilities = declareCapabilities(labels);
    this.events = new EventBridge(() => labels, log);
    this.navigation = new NavigationTable(resolveBlockKey, log);
    this.dispatcher = new ActionDispatcher({
      bot: () => session.bot,
      isAlive: () => session.isAlive(),
      handles: () => this.handles,
      vitals: () => (session.bot ? readVitals(labels, session.bot) : []),
      events: this.events,
      waitForRespawn: () => new Promise((resolve) => session.once("respawned", resolve)),
    });
    session.on("lost", () => {
      this.events.detach();
      this.events.emit({ kind: "session", tick: this.events.tick, state: "lost" });
    });
    session.on("reconnecting", () =>
      this.events.emit({ kind: "session", tick: this.events.tick, state: "reconnecting" }),
    );
    session.on("died", () => {
      const bot = session.bot;
      if (bot) this.events.emitDied(bot);
    });
    session.on("respawned", () => {
      const bot = session.bot;
      if (bot) {
        this.events.emit({
          kind: "respawned",
          tick: this.events.tick,
          position: {
            x: bot.entity.position.x,
            y: bot.entity.position.y,
            z: bot.entity.position.z,
          },
        });
      }
    });
  }

  /** Bind to a (re)connected bot. The factory calls this once the world's label table is open. */
  attachBot(bot: Bot): void {
    this.handles = new EntityHandles();
    this.navigation.attach(bot);
    this.events.attach(bot, this.handles);
    this.events.emit({ kind: "session", tick: this.events.tick, state: "connected" });
  }

  private context(): ObserveContext {
    const bot = this.session.bot;
    if (bot === null) throw new Error("mc: no link to the game (session lost)");
    return { bot, labels: this.labels, handles: this.handles, tick: this.events.tick };
  }

  observe(query?: ObservationQuery): Promise<Snapshot> {
    try {
      const snapshot = buildSnapshot(this.context(), query);
      for (const leak of findRawStrings(snapshot)) {
        if (this.reportedLeaks.has(leak)) continue;
        this.reportedLeaks.add(leak);
        this.log(`STRING LEAK in snapshot: ${leak}`);
      }
      return Promise.resolve(snapshot);
    } catch (error) {
      return Promise.reject(error);
    }
  }

  inspect(target: InspectTarget): Promise<Inspection> {
    try {
      return Promise.resolve(this.inspectSync(target));
    } catch (error) {
      return Promise.reject(error);
    }
  }

  private inspectSync(target: InspectTarget): Inspection {
    const ctx = this.context();
    switch (target.kind) {
      case "block": {
        const block = ctx.bot.blockAt(new MfVec3(target.pos.x, target.pos.y, target.pos.z));
        if (isEmptyBlock(block)) return { kind: "nothing" };
        return {
          kind: "block",
          block: observeBlock(ctx, block!),
          attrs: readBlockAttrs(this.labels, block!),
        };
      }
      case "entity": {
        const id = this.handles.gameIdFor(target.handle);
        const entity = id === undefined ? undefined : ctx.bot.entities[id];
        if (!entity || !entity.isValid) return { kind: "nothing" };
        return {
          kind: "entity",
          entity: observeEntity(ctx, entity),
          attrs: readEntityAttrs(this.labels, entity),
        };
      }
      case "slot": {
        const item = ctx.bot.inventory.slots[target.slot + 9];
        if (!item) return { kind: "nothing" };
        const stack = readItemStack(this.labels, item);
        return { kind: "item", stack, attrs: stack.attrs ?? [] };
      }
    }
  }

  act(request: ActionRequest, options?: ActionOptions): Promise<ActionResult> {
    return this.dispatcher.act(request, options);
  }

  subscribe(listener: EventListener): Unsubscribe {
    return this.events.subscribe(listener);
  }

  setNavigationCosts(costs: NavigationCosts): void {
    this.navigation.set(costs);
  }

  isAlive(): boolean {
    return this.session.isAlive();
  }

  async close(): Promise<void> {
    await this.session.close();
  }
}

export interface BundleOptions {
  readonly config?: McConfig;
  readonly log?: Logger;
}

/** Connect as George at the pinned version and return both faces. Resolves after the first spawn. */
export async function createMineflayerBundle(
  options: BundleOptions = {},
): Promise<MineflayerBundle> {
  const config = options.config ?? loadMcConfig();
  const log = options.log ?? ((line: string) => console.log(`[mc] ${line}`));
  const session = new BotSession(config, log);

  let table: LabelTable | null = null;
  const currentTable = (): LabelTable => {
    if (table === null) throw new Error("mc: label table not open yet");
    return table;
  };
  const labels = new ForwardingMinter(currentTable);
  const groundTruth = new ForwardingGroundTruth(currentTable);
  // The body minted every block id, so it may read them back — for the cost table only.
  const resolveBlockKey: ResolveBlockKey = (id) => {
    const real = currentTable().view.resolve(id);
    return real?.kind === "block" ? real.key : undefined;
  };

  const openTableFor = async (world: WorldIdentity): Promise<void> => {
    const worldId = deriveWorldId(config, world);
    if (table?.minter.worldId === worldId) return;
    if (world.hashedSeed === null) {
      log("login packet carried no hashedSeed; worldId falls back to host/port/version only");
    }
    if (table) await table.minter.persist();
    table = await openLabelTable({ dataDir: config.dataDir, worldId });
    log(`label table open for world ${worldId} (${table.view.entries().length} entries)`);
  };

  const botListeners = new Set<(bot: Bot) => void>();
  const body: BodyAccess = {
    onBot: (listener) => {
      botListeners.add(listener);
      const bot = session.bot;
      if (bot) listener(bot);
      return () => botListeners.delete(listener);
    },
    current: () => session.bot,
  };

  // Order matters: the capability declaration and the first event both mint ids, so the world's
  // table must be open before the adapter exists. The session's `bot` event is consumed here;
  // once the table is open the bot is handed to the adapter (built on the first spawn) and to the
  // body listeners.
  let adapter: MineflayerAdapter | null = null;
  let firstReady: (() => void) | null = null;
  const firstBundle = new Promise<void>((resolve) => {
    firstReady = resolve;
  });
  session.on("bot", (bot, world) => {
    void openTableFor(world)
      .then(() => {
        adapter ??= new MineflayerAdapter(session, labels, resolveBlockKey, log);
        adapter.attachBot(bot);
        for (const listener of botListeners) {
          try {
            listener(bot);
          } catch (error) {
            log(`body listener threw: ${(error as Error).message}`);
          }
        }
        firstReady?.();
        firstReady = null;
      })
      .catch((error: unknown) => log(`label table open failed: ${(error as Error).message}`));
  });

  await session.start();
  await firstBundle;
  if (adapter === null) throw new Error("mc: adapter did not initialise after first spawn");
  return { agent: adapter, groundTruth, body, labels };
}
