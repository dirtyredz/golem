/**
 * Connection settings for the Minecraft body, read from the environment (`.env`, see
 * `.env.example`). This is the only place the `MC_*` keys are named; everything above the adapter
 * is handed opaque ids, never a host or a version.
 */

export interface McConfig {
  readonly host: string;
  readonly port: number;
  /** Passed to Mineflayer EXPLICITLY — never auto-detected (docs/GOTCHAS.md). */
  readonly version: string;
  /** The agent's login name. */
  readonly username: string;
  /** Root of git-ignored runtime state; the label table lands under `<dataDir>/<worldId>/`. */
  readonly dataDir: string;
}

const DEFAULTS: McConfig = {
  host: "localhost",
  port: 25565,
  version: "1.21.4",
  username: "George",
  dataDir: "data/runtime",
};

export function loadMcConfig(env: NodeJS.ProcessEnv = process.env): McConfig {
  const port = Number(env["MC_PORT"] ?? DEFAULTS.port);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new Error(`MC_PORT must be a TCP port, got ${env["MC_PORT"]}`);
  }
  return {
    host: env["MC_HOST"] || DEFAULTS.host,
    port,
    version: env["MC_VERSION"] || DEFAULTS.version,
    username: env["MC_USERNAME"] || DEFAULTS.username,
    dataDir: env["DATA_RUNTIME_DIR"] || DEFAULTS.dataDir,
  };
}
