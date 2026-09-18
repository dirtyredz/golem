/**
 * A stat-tile trend: a 2px line over a 10% wash, an end marker with a surface ring, no axes. The
 * hover layer snaps a hairline to the nearest sample and reads its value — the tile's value
 * already shows "now", so the tooltip is for "what was it a minute ago".
 */

import { useState } from "react";

import { ChartTooltip } from "./ChartTooltip.js";
import { nearestIndex, pointerX } from "./hover.js";
import { extent, scaleLinear, type Domain } from "./scale.js";
import { useMeasuredWidth } from "./use-width.js";

export function Sparkline({
  values,
  domain,
  labels,
  height = 30,
  color = "var(--series-1)",
  format = (v: number) => String(v),
}: {
  readonly values: readonly number[];
  /** Fixed y domain (a vital's 0..max); defaults to the data's extent. */
  readonly domain?: Domain | undefined;
  /** Per-point x label for the tooltip (a tick, a time). */
  readonly labels?: readonly string[];
  readonly height?: number;
  readonly color?: string;
  readonly format?: (value: number) => string;
}) {
  const [wrapper, width] = useMeasuredWidth<HTMLDivElement>(120);
  const [hover, setHover] = useState<number | null>(null);

  const pad = 5;
  const n = values.length;
  const x = scaleLinear([0, Math.max(1, n - 1)], [pad, width - pad]);
  const y = scaleLinear(domain ?? extent(values), [height - pad, pad]);
  const xs = values.map((_, i) => x(i));
  const points = values.map((v, i) => `${xs[i]},${y(v)}`);
  const linePath = n > 0 ? `M${points.join(" L")}` : "";
  const areaPath =
    n > 1 ? `${linePath} L${xs[n - 1]},${height - pad} L${xs[0]},${height - pad} Z` : "";
  const last = values[n - 1];
  const hovered = hover !== null ? values[hover] : undefined;

  return (
    <div ref={wrapper} className="chart chart-sparkline">
      <svg
        width={width}
        height={height}
        role="img"
        aria-label={`trend, ${n} samples`}
        onPointerMove={(e) => setHover(nearestIndex(xs, pointerX(e)))}
        onPointerLeave={() => setHover(null)}
      >
        {areaPath ? <path d={areaPath} className="chart-area" style={{ fill: color }} /> : null}
        {linePath ? <path d={linePath} className="chart-line" style={{ stroke: color }} /> : null}
        {last !== undefined ? (
          <circle cx={xs[n - 1]} cy={y(last)} r={4} className="chart-dot" style={{ fill: color }} />
        ) : null}
        {hover !== null && hovered !== undefined ? (
          <>
            <line
              x1={xs[hover]}
              x2={xs[hover]}
              y1={pad}
              y2={height - pad}
              className="chart-crosshair"
            />
            <circle
              cx={xs[hover]}
              cy={y(hovered)}
              r={4}
              className="chart-dot"
              style={{ fill: color }}
            />
          </>
        ) : null}
      </svg>
      {hover !== null && hovered !== undefined ? (
        <ChartTooltip
          x={xs[hover] ?? 0}
          width={width}
          title={labels?.[hover]}
          rows={[{ label: "", value: format(hovered), color }]}
        />
      ) : null}
    </div>
  );
}
