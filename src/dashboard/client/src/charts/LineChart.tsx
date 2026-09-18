/**
 * Lines over a shared x/y: one series or several (categorical colours in fixed slot order; a
 * legend whenever there are two or more). `step` draws step-after lines for cumulative counters.
 * Recessive hairline grid, clean y ticks, first/mid/last x labels, a crosshair that reads every
 * series at the nearest x. The endpoint of a single series is direct-labelled; nothing else is.
 */

import { useState } from "react";

import { ChartTooltip, type TooltipRow } from "./ChartTooltip.js";
import { nearestIndex, pointerX } from "./hover.js";
import { Legend } from "./Legend.js";
import { extent, niceDomain, niceTicks, scaleLinear, type Domain } from "./scale.js";
import { useMeasuredWidth } from "./use-width.js";

export interface LinePoint {
  readonly x: number;
  readonly y: number;
}

export interface LineSeries {
  readonly name: string;
  readonly color: string;
  readonly points: readonly LinePoint[];
}

const MARGIN = { top: 8, right: 14, bottom: 20, left: 40 };

/** The series' value at `x`: an exact point, or (step lines) the last point at or before it. */
function valueAt(series: LineSeries, x: number, step: boolean): number | undefined {
  let last: number | undefined;
  for (const p of series.points) {
    if (p.x === x) return p.y;
    if (p.x > x) break;
    last = p.y;
  }
  return step ? last : undefined;
}

export function LineChart({
  series,
  height = 130,
  step = false,
  xFormat = (v: number) => String(v),
  yFormat = (v: number) => String(v),
  xDomain,
  yDomain,
  title,
}: {
  readonly series: readonly LineSeries[];
  readonly height?: number;
  readonly step?: boolean;
  readonly xFormat?: (x: number) => string;
  readonly yFormat?: (y: number) => string;
  readonly xDomain?: Domain;
  readonly yDomain?: Domain;
  /** Read out by assistive tech; the visible title is the section heading. */
  readonly title?: string;
}) {
  const [wrapper, width] = useMeasuredWidth<HTMLDivElement>(320);
  const [hover, setHover] = useState<number | null>(null);

  const allPoints = series.flatMap((s) => s.points);
  const dx = xDomain ?? extent(allPoints.map((p) => p.x));
  const dy = yDomain ?? niceDomain(extent(allPoints.map((p) => p.y)));
  const endLabel = series.length === 1;
  const right = MARGIN.right + (endLabel ? 36 : 0);
  const x = scaleLinear(dx, [MARGIN.left, width - right]);
  const y = scaleLinear(dy, [height - MARGIN.bottom, MARGIN.top]);

  /** Every distinct x across series, ascending — the crosshair's snap positions. */
  const columns = [...new Set(allPoints.map((p) => p.x))].sort((a, b) => a - b);
  const columnXs = columns.map(x);
  const yTicks = niceTicks(dy, 3);
  const xTicks = niceTicks(dx, 3);
  const showMarkers = allPoints.length <= 60;

  const pathFor = (s: LineSeries): string => {
    if (s.points.length === 0) return "";
    const parts: string[] = [];
    s.points.forEach((p, i) => {
      const px = x(p.x);
      const py = y(p.y);
      if (i === 0) parts.push(`M${px},${py}`);
      else if (step) parts.push(`H${px} V${py}`);
      else parts.push(`L${px},${py}`);
    });
    return parts.join(" ");
  };

  const hoverX = hover !== null ? columns[hover] : undefined;
  const rows: TooltipRow[] =
    hoverX === undefined
      ? []
      : series.flatMap((s) => {
          const v = valueAt(s, hoverX, step);
          return v === undefined
            ? []
            : [{ label: s.name, value: yFormat(v), color: s.color } satisfies TooltipRow];
        });

  return (
    <div ref={wrapper} className="chart">
      <svg
        width={width}
        height={height}
        role="img"
        aria-label={title ?? "line chart"}
        onPointerMove={(e) => setHover(nearestIndex(columnXs, pointerX(e)))}
        onPointerLeave={() => setHover(null)}
      >
        {yTicks.map((t) => (
          <g key={`y${t}`}>
            <line x1={MARGIN.left} x2={width - right} y1={y(t)} y2={y(t)} className="chart-grid" />
            <text x={MARGIN.left - 6} y={y(t)} className="chart-tick chart-tick-y">
              {yFormat(t)}
            </text>
          </g>
        ))}
        {xTicks.map((t) => (
          <text key={`x${t}`} x={x(t)} y={height - 5} className="chart-tick chart-tick-x">
            {xFormat(t)}
          </text>
        ))}
        {series.map((s) => (
          <path key={s.name} d={pathFor(s)} className="chart-line" style={{ stroke: s.color }} />
        ))}
        {showMarkers
          ? series.map((s) =>
              s.points.map((p, i) => (
                <circle
                  key={`${s.name}-${i}`}
                  cx={x(p.x)}
                  cy={y(p.y)}
                  r={3.5}
                  className="chart-dot"
                  style={{ fill: s.color }}
                />
              )),
            )
          : null}
        {endLabel
          ? series.map((s) => {
              const end = s.points.at(-1);
              return end ? (
                <text
                  key={`${s.name}-end`}
                  x={x(end.x) + 8}
                  y={y(end.y)}
                  className="chart-tick chart-end-label"
                >
                  {yFormat(end.y)}
                </text>
              ) : null;
            })
          : null}
        {hoverX !== undefined ? (
          <>
            <line
              x1={x(hoverX)}
              x2={x(hoverX)}
              y1={MARGIN.top}
              y2={height - MARGIN.bottom}
              className="chart-crosshair"
            />
            {series.map((s) => {
              const v = valueAt(s, hoverX, step);
              return v === undefined ? null : (
                <circle
                  key={`${s.name}-hover`}
                  cx={x(hoverX)}
                  cy={y(v)}
                  r={4.5}
                  className="chart-dot"
                  style={{ fill: s.color }}
                />
              );
            })}
          </>
        ) : null}
      </svg>
      {hoverX !== undefined && rows.length > 0 ? (
        <ChartTooltip x={x(hoverX)} width={width} title={xFormat(hoverX)} rows={rows} />
      ) : null}
      {series.length > 1 ? (
        <Legend items={series.map((s) => ({ name: s.name, color: s.color, shape: "line" }))} />
      ) : null}
    </div>
  );
}
