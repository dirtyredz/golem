/**
 * Linear scales and "nice" ticks for the inline-SVG charts. Pure functions, no React: a chart
 * maps data → pixels here and draws the result itself.
 */

export type Domain = readonly [number, number];

export function extent(values: readonly number[]): Domain {
  let min = Infinity;
  let max = -Infinity;
  for (const v of values) {
    if (v < min) min = v;
    if (v > max) max = v;
  }
  return Number.isFinite(min) ? [min, max] : [0, 1];
}

/** data → pixel; a zero-span domain maps everything to the range start. */
export function scaleLinear(domain: Domain, range: Domain): (value: number) => number {
  const [d0, d1] = domain;
  const [r0, r1] = range;
  const span = d1 - d0;
  if (span === 0) return () => r0;
  return (value) => r0 + ((value - d0) / span) * (r1 - r0);
}

/** A 1/2/5 × 10^k step that yields about `count` intervals over `span`. */
function niceStep(span: number, count: number): number {
  const raw = span / Math.max(1, count);
  const power = 10 ** Math.floor(Math.log10(raw));
  const fraction = raw / power;
  const nice = fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 5 ? 5 : 10;
  return nice * power;
}

/** Clean tick values inside `domain` (inclusive), about `count` of them. */
export function niceTicks(domain: Domain, count = 4): number[] {
  const [min, max] = domain;
  if (!(max > min)) return [min];
  const step = niceStep(max - min, count);
  const ticks: number[] = [];
  for (let t = Math.ceil(min / step) * step; t <= max + step * 1e-9; t += step) {
    ticks.push(Number(t.toFixed(12)));
  }
  return ticks;
}

/** Extend `domain` so its top lands on a tick; the floor is pinned to `floor` (0 for bars). */
export function niceDomain(domain: Domain, count = 4, floor: number | null = 0): Domain {
  const min = floor === null ? domain[0] : Math.min(floor, domain[0]);
  const max = domain[1] <= min ? min + 1 : domain[1];
  const step = niceStep(max - min, count);
  return [min, Math.ceil(max / step) * step];
}
