/**
 * A legend row for two or more series (a single series needs none — the title names it). The
 * swatch mirrors the mark: a short line for lines, a rect for bars/areas, a dot for markers.
 * Names wear text tokens; only the swatch carries the colour.
 */

import type { ReactNode } from "react";

export interface LegendItem {
  readonly name: ReactNode;
  readonly color: string;
  readonly shape?: "line" | "rect" | "dot" | "ring";
}

export function Legend({ items }: { readonly items: readonly LegendItem[] }) {
  return (
    <div className="legend" aria-label="legend">
      {items.map((item, index) => (
        <span key={index} className="legend-item">
          <span
            className={`legend-swatch legend-${item.shape ?? "line"}`}
            style={{ ["--swatch" as string]: item.color }}
          />
          {item.name}
        </span>
      ))}
    </div>
  );
}
