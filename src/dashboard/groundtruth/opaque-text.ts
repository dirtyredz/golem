/**
 * Finding opaque ids inside free text. Shared by the server's stub `unrelabel` and the client's
 * dual-view renderer, so both agree on what counts as an id. Pure; no runtime dependencies.
 */

import type { OpaqueId } from "../../adapter/index.js";

/** Matches `<kind>_<number>` for every namespace in `OpaqueKind`. */
export const OPAQUE_ID_PATTERN = /\b(entity|block|item|stat|attr|slot|cause|signal|teach)_(\d+)\b/g;

export type TextSegment =
  { readonly kind: "text"; readonly text: string } | { readonly kind: "id"; readonly id: OpaqueId };

/** Split text into plain runs and opaque-id tokens, in order. */
export function splitOpaqueText(text: string): TextSegment[] {
  const segments: TextSegment[] = [];
  let last = 0;
  for (const match of text.matchAll(OPAQUE_ID_PATTERN)) {
    const start = match.index;
    if (start > last) segments.push({ kind: "text", text: text.slice(last, start) });
    segments.push({ kind: "id", id: match[0] as OpaqueId });
    last = start + match[0].length;
  }
  if (last < text.length) segments.push({ kind: "text", text: text.slice(last) });
  return segments;
}

export function isOpaqueId(value: string): value is OpaqueId {
  return new RegExp(`^${OPAQUE_ID_PATTERN.source}$`).test(value);
}
