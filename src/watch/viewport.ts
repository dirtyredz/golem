/**
 * The prismarine-viewer viewport — VIEWPORT ONLY. The dashboard (`src/dashboard/`) frames it;
 * nothing else (stats, decisions, panels) belongs here.
 *
 * Isolation rules (docs/GOTCHAS.md): the viewer is loaded lazily, inside a try/catch, and every
 * failure — module missing, native build broken, port taken — degrades to a logged warning while
 * the bot keeps running headless. Nothing in here can reject the agent's start-up or throw into it.
 *
 * Privileged consumer: receives the body hook from `src/mc/` (to attach the viewer to each
 * (re)connected bot) and the `GroundTruthView`, which it only carries for the dashboard's legend.
 * Localhost, no auth (BACKLOG "Viewer auth").
 */

import { createServer } from "node:net";

import type { GroundTruthView } from "../adapter/groundtruth.js";
import type { BodyAccess } from "../mc/mineflayer-adapter.js";

type Bot = Parameters<Parameters<BodyAccess["onBot"]>[0]>[0];

/** The one function this module needs from prismarine-viewer; its bundled typings are stale. */
type ViewerModule = {
  mineflayer(
    bot: Bot,
    settings: { port: number; firstPerson: boolean; viewDistance: number },
  ): void;
};

/** prismarine-viewer hangs `viewer.close()` on the bot object it was attached to. */
type ViewedBot = Bot & { viewer?: { close(): void } };

export type ViewportStatus = "starting" | "serving" | "unavailable" | "closed";

export interface ViewportOptions {
  readonly body: BodyAccess;
  readonly groundTruth: GroundTruthView;
  readonly port: number;
  /**
   * Camera mode. Default `false` = third-person (George's body is drawn as a follow-mesh); `true` =
   * first-person, camera at George's eyes, tracking his look every move.
   *
   * LIMITATION (stock prismarine-viewer 1.33.0, `viewer/lib/index.js`): the third-person web client
   * frames the bot only ONCE — on the first position update it sets the OrbitControls target on the
   * bot and parks the camera ~20 blocks up/out — then only the follow-mesh tracks the bot; the
   * camera itself does not auto-follow and there is no over-the-shoulder offset. First-person is the
   * only stock mode whose camera stays on George and follows continuously. True over-the-shoulder
   * third-person following would require serving a patched viewer client (a larger change than this
   * module — see docs/BACKLOG.md).
   */
  readonly firstPerson?: boolean;
  readonly viewDistance?: number;
  readonly log?: (line: string) => void;
}

export interface ViewportHandle {
  readonly url: string;
  /** For the dashboard's legend; the viewport itself does not read it. */
  readonly groundTruth: GroundTruthView;
  status(): ViewportStatus;
  close(): void;
}

const PORT_FREE_RETRIES = 10;
const PORT_FREE_RETRY_MS = 300;

function portIsFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const probe = createServer();
    probe.once("error", () => resolve(false));
    probe.listen(port, "127.0.0.1", () => probe.close(() => resolve(true)));
  });
}

async function waitForFreePort(port: number): Promise<boolean> {
  for (let i = 0; i < PORT_FREE_RETRIES; i++) {
    if (await portIsFree(port)) return true;
    await new Promise((r) => setTimeout(r, PORT_FREE_RETRY_MS));
  }
  return false;
}

async function loadViewer(): Promise<ViewerModule | null> {
  const mod = (await import("prismarine-viewer")) as unknown as {
    default?: Partial<ViewerModule>;
  } & Partial<ViewerModule>;
  const fn = mod.mineflayer ?? mod.default?.mineflayer;
  return typeof fn === "function" ? { mineflayer: fn } : null;
}

/** Start serving the viewport. Never throws; check `status()` to see whether it came up. */
export function startViewport(options: ViewportOptions): ViewportHandle {
  const log = options.log ?? ((line: string) => console.log(`[watch] ${line}`));
  const url = `http://localhost:${options.port}`;
  let status: ViewportStatus = "starting";
  let attached: ViewedBot | null = null;
  let unsubscribe: (() => void) | null = null;

  const detach = (): void => {
    try {
      attached?.viewer?.close();
    } catch (error) {
      log(`viewer close failed: ${(error as Error).message}`);
    }
    attached = null;
  };

  const attach = async (viewer: ViewerModule, bot: Bot): Promise<void> => {
    detach();
    if (!(await waitForFreePort(options.port))) {
      status = "unavailable";
      log(`port ${options.port} is busy; viewport not served (bot keeps running)`);
      return;
    }
    try {
      viewer.mineflayer(bot, {
        port: options.port,
        firstPerson: options.firstPerson ?? false,
        viewDistance: options.viewDistance ?? 6,
      });
      attached = bot;
      status = "serving";
      log(`viewport at ${url}`);
    } catch (error) {
      status = "unavailable";
      log(`viewer failed to start: ${(error as Error).message} (bot keeps running)`);
    }
  };

  void loadViewer()
    .then((viewer) => {
      if (status === "closed") return;
      if (viewer === null) {
        status = "unavailable";
        log("prismarine-viewer did not expose mineflayer(); viewport unavailable");
        return;
      }
      unsubscribe = options.body.onBot((bot) => {
        void attach(viewer, bot);
      });
    })
    .catch((error: unknown) => {
      status = "unavailable";
      log(
        `prismarine-viewer could not be loaded (native canvas build?): ${(error as Error).message} — running headless`,
      );
    });

  return {
    url,
    groundTruth: options.groundTruth,
    status: () => status,
    close: () => {
      status = "closed";
      unsubscribe?.();
      detach();
    },
  };
}
