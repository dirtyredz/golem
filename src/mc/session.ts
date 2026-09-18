/**
 * The link to the server: connect at the pinned version, load the plugins, survive `kicked` /
 * `end` with a reconnect, survive death with a respawn. Nothing about observations or actions
 * lives here — this file only answers "is there a body right now, and which one".
 *
 * A reconnect produces a NEW `Bot` object (Mineflayer cannot reuse one), so consumers never keep a
 * `bot` reference across ticks: they read `session.bot` each time and re-bind through `onBot`.
 *
 * Non-negotiable (docs/GOTCHAS.md "Respawn is the reset, but the process is not"): no path in here
 * throws out of an event handler, and a bot `error` is logged, never fatal.
 */

import { EventEmitter } from "node:events";

import mineflayer, { type Bot } from "mineflayer";
import pathfinderPlugin from "mineflayer-pathfinder";
import pvpPlugin from "mineflayer-pvp";
import hawkeyePlugin from "minecrafthawkeye";

import type { McConfig } from "./config.js";
import { captureDamageTypes } from "./damage-types.js";
import { readWorldIdentity, type WorldIdentity } from "./world-id.js";

const { pathfinder } = pathfinderPlugin;
const { plugin: pvp } = pvpPlugin;
const hawkeye = hawkeyePlugin.default;

export type SessionState = "connecting" | "connected" | "lost" | "closed";

export interface SessionEvents {
  /** A bot has spawned into the world for the first time in this connection. */
  bot: [bot: Bot, world: WorldIdentity];
  /** The link dropped; a reconnect is scheduled unless `close()` was called. */
  lost: [reason: string];
  reconnecting: [delayMs: number];
  died: [];
  respawned: [];
}

const RECONNECT_MIN_MS = 5_000;
const RECONNECT_MAX_MS = 60_000;
/** Upper bound on waiting for chunks after (re)spawn before announcing the body anyway. */
const CHUNK_WAIT_MAX_MS = 10_000;

export class BotSession extends EventEmitter<SessionEvents> {
  private current: Bot | null = null;
  private state: SessionState = "closed";
  private alive = false;
  private attempt = 0;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private world: WorldIdentity = { hashedSeed: null, dimensionName: null };
  /** Set while `start()` is waiting for the first spawn; `close()` calls it to release the caller. */
  private pendingStart: (() => void) | null = null;

  constructor(
    private readonly config: McConfig,
    private readonly log: (line: string) => void,
  ) {
    super();
  }

  /** The live body, or null between connections. */
  get bot(): Bot | null {
    return this.current;
  }

  get sessionState(): SessionState {
    return this.state;
  }

  /** Whether a body currently exists to act with (false between death and respawn, and while disconnected). */
  isAlive(): boolean {
    return this.current !== null && this.alive;
  }

  /**
   * Connect and resolve once the first body has spawned. Later reconnects are automatic.
   *
   * A server that isn't reachable at startup is NOT fatal: a failed initial connect goes down the
   * same backoff-retry path as a mid-run drop (`handleLost`), so George waits out a server that is
   * still booting rather than exiting (docs/GOTCHAS.md "The initial connect retries too"). The
   * promise therefore stays pending across failed attempts and settles only on the first spawn — or
   * rejects if `close()` is called first, so a caller awaiting the first body is released on a stop
   * that arrives mid-retry.
   */
  start(): Promise<Bot> {
    return new Promise((resolve, reject) => {
      const onBot = (bot: Bot): void => {
        this.pendingStart = null;
        resolve(bot);
      };
      this.pendingStart = (): void => {
        this.off("bot", onBot);
        reject(
          new Error(`mc: closed before connecting to ${this.config.host}:${this.config.port}`),
        );
      };
      this.once("bot", onBot);
      this.connect();
    });
  }

  /** Disconnect for good; no reconnect follows. */
  async close(): Promise<void> {
    this.state = "closed";
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    if (this.pendingStart) {
      const release = this.pendingStart;
      this.pendingStart = null;
      release();
    }
    const bot = this.current;
    this.current = null;
    this.alive = false;
    if (bot) {
      await new Promise<void>((resolve) => {
        const done = (): void => resolve();
        bot.once("end", done);
        setTimeout(done, 2_000).unref();
        bot.quit();
      });
    }
  }

  private connect(): void {
    this.state = "connecting";
    this.log(
      `connecting to ${this.config.host}:${this.config.port} as ${this.config.username} (v${this.config.version}, attempt ${this.attempt + 1})`,
    );
    let bot: Bot;
    try {
      bot = mineflayer.createBot({
        host: this.config.host,
        port: this.config.port,
        username: this.config.username,
        version: this.config.version,
        auth: "offline",
        respawn: true,
        hideErrors: true,
      });
    } catch (error) {
      this.handleLost(`createBot threw: ${(error as Error).message}`);
      return;
    }
    this.current = bot;
    this.alive = false;

    // Bind now, at creation: the damage-type registry arrives during the configuration phase, before
    // the play login and long before spawn, so a post-spawn consumer (EventBridge) would miss it.
    // This only records login-time data for the privileged reverse view; no name reaches the agent.
    captureDamageTypes(bot);

    bot._client.once("login", (packet: unknown) => {
      this.world = readWorldIdentity(packet);
    });
    bot.once("spawn", () => {
      this.attempt = 0;
      this.state = "connected";
      this.alive = true;
      this.loadPlugins(bot);
      this.log(`spawned; world hashedSeed=${this.world.hashedSeed ?? "?"}`);
      // `spawn` fires before the surrounding chunks arrive; a body announced now would observe an
      // empty world. Wait for the chunks so the first snapshot has ground in it.
      this.whenChunksLoaded(bot, () => this.emit("bot", bot, this.world));
    });
    bot.on("death", () => {
      this.alive = false;
      this.emit("died");
    });
    bot.on("respawn", () => {
      // Fires on every respawn packet, including dimension changes; the `spawn` that follows marks
      // the body usable again.
      bot.once("spawn", () => {
        if (this.current !== bot) return;
        this.alive = true;
        this.whenChunksLoaded(bot, () => this.emit("respawned"));
      });
    });
    bot.on("kicked", (reason) => this.log(`kicked: ${String(reason)}`));
    bot.on("error", (error) => this.log(`bot error: ${error.message}`));
    bot.on("end", (reason) => {
      if (this.current !== bot) return;
      this.current = null;
      this.alive = false;
      if (this.state === "closed") return;
      this.handleLost(String(reason));
    });
  }

  /** Run `then` once the chunks around the body are loaded (or after a bounded wait), if the bot is still current. */
  private whenChunksLoaded(bot: Bot, then: () => void): void {
    const timeout = new Promise<void>((resolve) => setTimeout(resolve, CHUNK_WAIT_MAX_MS));
    void Promise.race([bot.waitForChunksToLoad().catch(() => undefined), timeout]).then(() => {
      if (this.current === bot) then();
    });
  }

  /** Load the three plugins. The movement-cost table is installed by `actions/navigation.ts` on attach. */
  private loadPlugins(bot: Bot): void {
    bot.loadPlugin(pathfinder);
    bot.loadPlugin(pvp);
    bot.loadPlugin(hawkeye);
  }

  private handleLost(reason: string): void {
    this.state = "lost";
    this.log(`link lost: ${reason}`);
    this.emit("lost", reason);
    const delay = Math.min(RECONNECT_MIN_MS * 2 ** this.attempt, RECONNECT_MAX_MS);
    this.attempt += 1;
    this.emit("reconnecting", delay);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.state !== "closed") this.connect();
    }, delay);
  }
}
