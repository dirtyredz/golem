/**
 * Categorical slot → CSS colour. Slots are assigned in fixed order by entity (a category keeps
 * its colour when others come and go) and never cycled: past the last slot a series folds into
 * the de-emphasis gray, which is the "Other" treatment rather than a generated hue.
 */

export const SERIES_SLOTS = 4;

export function seriesColor(slot: number): string {
  return slot >= 0 && slot < SERIES_SLOTS ? `var(--series-${slot + 1})` : "var(--ink-3)";
}
