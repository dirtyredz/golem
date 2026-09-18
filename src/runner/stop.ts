/**
 * `npm run stop` — ask a running George to shut down gracefully, then make sure it is gone.
 *
 * 1. Connect to the control endpoint and send `stop`; wait for the socket to close (shutdown ran).
 * 2. If nothing answers but a pid file names a live process, or the process outlives the grace
 *    period, fall back to a hard kill of the process tree so the operator is never left with a
 *    zombie. Exit code 0 = stopped (or was not running), 1 = could not stop.
 */

import { execFile } from "node:child_process";
import { connect } from "node:net";

import { loadRunnerConfig, readPidFile } from "./control.js";

const GRACE_MS = 20_000;

try {
  process.loadEnvFile(".env");
} catch {
  // No .env: defaults apply.
}

const config = loadRunnerConfig();
const log = (line: string): void => console.log(`[stop] ${line}`);

function requestStop(port: number): Promise<"stopped" | "not_running" | "timeout"> {
  return new Promise((resolve) => {
    const socket = connect({ host: "127.0.0.1", port });
    const timer = setTimeout(() => {
      socket.destroy();
      resolve("timeout");
    }, GRACE_MS);
    socket.once("connect", () => socket.write("stop\n"));
    // Drain the `stopping` reply. On Windows a socket left with unread inbound data does not
    // surface the peer's close as an `end`/`close` event, so without this the graceful stop would
    // never be observed and every stop would fall through to the hard-kill below (GOTCHAS.md).
    socket.resume();
    socket.once("close", () => {
      clearTimeout(timer);
      resolve("stopped");
    });
    socket.once("error", () => {
      clearTimeout(timer);
      resolve("not_running");
    });
  });
}

function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function killTree(pid: number): Promise<void> {
  return new Promise((resolve) => {
    const args =
      process.platform === "win32" ? ["/PID", String(pid), "/T", "/F"] : ["-TERM", String(pid)];
    execFile(process.platform === "win32" ? "taskkill" : "kill", args, () => resolve());
  });
}

async function main(): Promise<number> {
  const pid = await readPidFile(config.pidFile);
  const outcome = await requestStop(config.controlPort);
  if (outcome === "stopped") {
    log("George stopped gracefully");
    return 0;
  }
  if (pid === null || !isProcessAlive(pid)) {
    log(outcome === "not_running" ? "George is not running" : "George exited");
    return 0;
  }
  log(`graceful stop ${outcome}; killing pid ${pid} and its children`);
  await killTree(pid);
  await new Promise((r) => setTimeout(r, 1_000));
  if (isProcessAlive(pid)) {
    log(`pid ${pid} is still alive`);
    return 1;
  }
  return 0;
}

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    log(`failed: ${(error as Error).message}`);
    process.exit(1);
  },
);
