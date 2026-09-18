/**
 * Columns from a single baseline, one hue (the categories are nominal — an epoch is not "more"
 * than the last, so no ramp). Capped at 24px wide with a 4px rounded cap and a square foot; the
 * band's leftover is air. The tallest column is direct-labelled; every column's value and its
 * detail rows live in the per-column tooltip.
 */

import { useState } from "react";

import { ChartTooltip, type TooltipRow } from "./ChartTooltip.js";
import { niceDomain, niceTicks, scaleLinear } from "./scale.js";
import { useMeasuredWidth } from "./use-width.js";

export interface ColumnItem {
  readonly label: string;
  readonly value: number;
  /** Extra rows for the tooltip (the terms behind the value). */
  readonly detail?: readonly TooltipRow[];
}

const MARGIN = { top: 14, right: 8, bottom: 20, left: 36 };
const MAX_WIDTH = 24;
const CAP_RADIUS = 4;

/** A column path: rounded at the top, square at the baseline. */
function columnPath(cx: number, w: number, top: number, base: number): string {
  const r = Math.min(CAP_RADIUS, w / 2, Math.max(0, base - top));
  const left = cx - w / 2;
  const right = cx + w / 2;
  return [
    `M${left},${base}`,
    `V${top + r}`,
    `Q${left},${top} ${left + r},${top}`,
    `H${right - r}`,
    `Q${right},${top} ${right},${top + r}`,
    `V${base}`,
    "Z",
  ].join(" ");
}

export function ColumnChart({
  items,
  height = 130,
  color = "var(--series-1)",
  yFormat = (v: number) => String(v),
  title,
}: {
  readonly items: readonly ColumnItem[];
  readonly height?: number;
  readonly color?: string;
  readonly yFormat?: (y: number) => string;
  readonly title?: string;
}) {
  const [wrapper, width] = useMeasuredWidth<HTMLDivElement>(320);
  const [hover, setHover] = useState<number | null>(null);

  const plotWidth = Math.max(0, width - MARGIN.left - MARGIN.right);
  const band = items.length > 0 ? plotWidth / items.length : plotWidth;
  const columnWidth = Math.min(MAX_WIDTH, band * 0.6);
  const base = height - MARGIN.bottom;
  const dy = niceDomain([0, Math.max(0, ...items.map((i) => i.value))], 3);
  const y = scaleLinear(dy, [base, MARGIN.top]);
  const cx = (index: number) => MARGIN.left + band * (index + 0.5);
  const yTicks = niceTicks(dy, 3);
  const maxIndex = items.reduce(
    (best, item, i, all) => (item.value > (all[best]?.value ?? -Infinity) ? i : best),
    0,
  );
  const hovered = hover !== null ? items[hover] : undefined;

  return (
    <div ref={wrapper} className="chart">
      <svg width={width} height={height} role="img" aria-label={title ?? "column chart"}>
        {yTicks.map((t) => (
          <g key={`y${t}`}>
            <line
              x1={MARGIN.left}
              x2={width - MARGIN.right}
              y1={y(t)}
              y2={y(t)}
              className="chart-grid"
            />
            <text x={MARGIN.left - 6} y={y(t)} className="chart-tick chart-tick-y">
              {yFormat(t)}
            </text>
          </g>
        ))}
        <line
          x1={MARGIN.left}
          x2={width - MARGIN.right}
          y1={base}
          y2={base}
          className="chart-axis"
        />
        {items.map((item, i) => (
          <g
            key={item.label}
            className={`chart-column ${hover === i ? "chart-column-hover" : ""}`}
            onPointerEnter={() => setHover(i)}
            onPointerLeave={() => setHover(null)}
          >
            {/* the whole band is the hit target, not just the painted column */}
            <rect
              x={cx(i) - band / 2}
              y={MARGIN.top}
              width={band}
              height={base - MARGIN.top}
              fill="transparent"
            />
            <path d={columnPath(cx(i), columnWidth, y(item.value), base)} style={{ fill: color }} />
            <text x={cx(i)} y={height - 5} className="chart-tick chart-tick-x">
              {item.label}
            </text>
            {i === maxIndex && items.length > 0 ? (
              <text
                x={cx(i)}
                y={y(item.value) - 4}
                className="chart-tick chart-tick-x chart-column-label"
              >
                {yFormat(item.value)}
              </text>
            ) : null}
          </g>
        ))}
      </svg>
      {hover !== null && hovered ? (
        <ChartTooltip
          x={cx(hover)}
          width={width}
          title={hovered.label}
          rows={[
            { label: "value", value: yFormat(hovered.value), color },
            ...(hovered.detail ?? []),
          ]}
        />
      ) : null}
    </div>
  );
}
