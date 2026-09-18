/**
 * `attack` — melee through `mineflayer-pvp`, ranged through `minecrafthawkeye`. The dispatcher
 * (`actions.ts`) owns serialization, cancellation, and the observed-effects window; this file
 * only drives the plugins and reports how the strike ended.
 *
 * Melee resolves when the target is gone (dead or out of view) — the result's effects then carry
 * the `entity_left`. Ranged: hawkeye equips the launcher from the inventory by name, aims, and
 * fires once (`oneShot`); it signals completion only through the bot's `auto_shot_stopped` event.
 * With no launcher in the inventory the request falls back to melee, as the contract says.
 *
 * hawkeye is single-bot, module-global state; a reconnect reloads it (session.ts). Its aim on
 * 1.21.4 is unverified in the field — see docs/GOTCHAS.md.
 */

import type { Bot } from "mineflayer";
import type { Entity } from "prismarine-entity";

import type { CancelSignal } from "./cancel.js";
import { Failed } from "./cancel.js";

/** Mirrors hawkeye's `Weapons` enum (the package does not export it at runtime). */
const LAUNCHERS = [
  "bow",
  "crossbow",
  "trident",
  "snowball",
  "egg",
  "ender_pearl",
  "splash_potion",
] as const;
type Launcher = (typeof LAUNCHERS)[number];

const POLL_MS = 100;

function poll(signal: CancelSignal, done: () => boolean): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setInterval(() => {
      const c = signal.cancelled();
      if (c) {
        clearInterval(timer);
        reject(c);
      } else if (done()) {
        clearInterval(timer);
        resolve();
      }
    }, POLL_MS);
  });
}

export async function attackMelee(bot: Bot, target: Entity, signal: CancelSignal): Promise<void> {
  await bot.pvp.attack(target);
  try {
    await poll(signal, () => !target.isValid || bot.pvp.target !== target);
  } finally {
    if (bot.pvp.target === target) bot.pvp.forceStop();
  }
  if (target.isValid) throw new Failed("nothing_happened");
}

/** The launcher hawkeye can use: the held one if it qualifies, else any in the inventory. */
export function findLauncher(bot: Bot): Launcher | null {
  const isLauncher = (name: string | undefined): name is Launcher =>
    name !== undefined && (LAUNCHERS as readonly string[]).includes(name);
  const held = bot.heldItem?.name;
  if (isLauncher(held)) return held;
  const carried = bot.inventory.items().find((item) => isLauncher(item.name));
  return carried ? (carried.name as Launcher) : null;
}

export async function attackRanged(
  bot: Bot,
  target: Entity,
  launcher: Launcher,
  signal: CancelSignal,
): Promise<void> {
  let stopped = false;
  const onStopped = (): void => {
    stopped = true;
  };
  bot.once("auto_shot_stopped", onStopped);
  try {
    // hawkeye's `Weapons` is a string enum whose values are these names.
    bot.hawkEye.oneShot(target, launcher as Parameters<Bot["hawkEye"]["oneShot"]>[1]);
    await poll(signal, () => stopped || !target.isValid);
  } finally {
    bot.removeListener("auto_shot_stopped", onStopped);
    if (!stopped) {
      try {
        bot.hawkEye.stop();
      } catch {
        // Nothing was in flight.
      }
    }
  }
}
