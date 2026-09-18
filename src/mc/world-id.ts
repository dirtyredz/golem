/**
 * Deriving the `worldId` the label table is keyed by (docs/ADAPTER.md leaves this to `mc/`).
 *
 * Same world → same id, so the relabeling table (and every lesson that names its ids) keeps
 * meaning across sessions and deaths; new world → new id → empty table with a fresh seed.
 *
 * Identity = `sha256(host : port : version : hashedSeed : dimensionName)`, truncated to 16 hex
 * chars. `hashedSeed` is the server's SHA-256-derived seed hash carried in the login packet
 * (`worldState.hashedSeed`, an i64 — protodef delivers it as a `[hi, lo]` pair). It changes
 * whenever the server regenerates its world, which is exactly the "new world" event we want to
 * detect, without exposing the actual seed. host/port keep two servers with the same seed apart.
 * When the packet lacks the field (a very old server), the id degrades to host/port/version and a
 * regenerated world would inherit the previous table — logged as a warning so the calibration run
 * is not silently contaminated.
 */

import { createHash } from "node:crypto";

export interface WorldIdentity {
  readonly hashedSeed: string | null;
  readonly dimensionName: string | null;
}

/** Pull the world-identifying fields out of a raw login packet without trusting its shape. */
export function readWorldIdentity(loginPacket: unknown): WorldIdentity {
  const packet = asRecord(loginPacket);
  const state = asRecord(packet?.["worldState"]) ?? packet;
  return {
    hashedSeed: formatI64(state?.["hashedSeed"]),
    dimensionName: typeof state?.["name"] === "string" ? state["name"] : null,
  };
}

export function deriveWorldId(
  connection: { readonly host: string; readonly port: number; readonly version: string },
  identity: WorldIdentity,
): string {
  const parts = [
    connection.host,
    String(connection.port),
    connection.version,
    identity.hashedSeed ?? "",
    identity.dimensionName ?? "",
  ];
  return createHash("sha256").update(parts.join(":")).digest("hex").slice(0, 16);
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : null;
}

function formatI64(value: unknown): string | null {
  if (typeof value === "bigint" || typeof value === "number") return String(value);
  if (Array.isArray(value) && value.length === 2) return `${value[0]}:${value[1]}`;
  return null;
}
