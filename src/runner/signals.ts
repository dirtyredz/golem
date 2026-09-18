/**
 * Process-level triggers for a graceful shutdown: Ctrl-C / Ctrl-Break in a console, SIGTERM
 * where the platform delivers it, and an uncaught exception (state may be inconsistent, so flush
 * and exit rather than limp on). Unhandled rejections are logged only — the process must survive
 * (docs/GOTCHAS.md); a rejection is not a reason to lose the run.
 */

import type { ShutdownRegistry } from "./shutdown.js";

const SIGNALS: NodeJS.Signals[] = ["SIGINT", "SIGTERM", "SIGBREAK", "SIGHUP"];

export function installSignalHandlers(
  shutdown: ShutdownRegistry,
  log: (line: string) => void,
  exit: (code: number) => void = (code) => process.exit(code),
): void {
  const trigger = (reason: string, code: number): void => {
    if (shutdown.started) return;
    void shutdown.run(reason).finally(() => exit(code));
  };
  for (const signal of SIGNALS) {
    try {
      process.on(signal, () => trigger(signal, 0));
    } catch {
      // Not every signal exists on every platform.
    }
  }
  process.on("uncaughtException", (error) => {
    log(`uncaught exception: ${error.stack ?? error.message}`);
    trigger("uncaught exception", 1);
  });
  process.on("unhandledRejection", (reason) => {
    log(
      `unhandled rejection: ${reason instanceof Error ? (reason.stack ?? reason.message) : String(reason)}`,
    );
  });
}
