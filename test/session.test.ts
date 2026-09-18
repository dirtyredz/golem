import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { McConfig } from "../src/mc/config.js";
import { BotSession } from "../src/mc/session.js";

const quiet = (): void => undefined;

// A loopback port with nothing listening: the TCP connect is refused fast, so this exercises the
// failed-initial-connect path without needing a live Minecraft server.
const deadConfig: McConfig = {
  host: "127.0.0.1",
  port: 25599,
  version: "1.21.4",
  username: "TestGeorge",
  dataDir: "data/runtime",
};

describe("session initial connect", () => {
  it("retries a failed initial connect with backoff instead of failing fast", async () => {
    const session = new BotSession(deadConfig, quiet);
    let settled: "resolved" | "rejected" | null = null;
    const start = session.start().then(
      () => {
        settled = "resolved";
      },
      () => {
        settled = "rejected";
      },
    );

    // The refused connect must schedule a retry, not reject start(). Wait on the event rather than
    // a fixed sleep so the test is deterministic.
    const delay = await new Promise<number>((resolve) => session.once("reconnecting", resolve));
    assert.equal(delay, 5_000, "first backoff is the 5 s floor, reused from the reconnect path");
    assert.equal(settled, null, "start() stays pending across a failed initial connect");

    // A stop that arrives mid-retry releases the pending start() and clears the backoff timer, so
    // shutdown is prompt rather than blocked on a server that may never come up.
    await session.close();
    await start;
    assert.equal(settled, "rejected", "close() releases a caller awaiting the first body");
  });
});
