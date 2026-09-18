/**
 * The hover layer's arithmetic: where the pointer is in SVG user units, and which data column is
 * nearest. Charts render in real pixels (see `use-width.ts`), so user units are pixels.
 */

import type { PointerEvent } from "react";

export function pointerX(event: PointerEvent<SVGSVGElement>): number {
  return event.clientX - event.currentTarget.getBoundingClientRect().left;
}

/** Index of the pixel position in `xs` (any order) closest to `x`; `-1` when empty. */
export function nearestIndex(xs: readonly number[], x: number): number {
  let best = -1;
  let bestDistance = Infinity;
  xs.forEach((candidate, index) => {
    const distance = Math.abs(candidate - x);
    if (distance < bestDistance) {
      best = index;
      bestDistance = distance;
    }
  });
  return best;
}
