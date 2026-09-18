/**
 * A generic multi-select chip row: one toggle chip per value, each showing a live count, with
 * all/none affordances. Shared by Logs (filter by record kind) and Decisions (filter by trigger).
 * Pure presentation — the owner holds the active set and decides what a toggle means.
 */

export interface FilterChipsProps<T extends string> {
  /** Every selectable value, in display order. */
  readonly values: readonly T[];
  /** value → how many items carry it (shown beside each chip). */
  readonly counts: ReadonlyMap<T, number>;
  /** The values currently shown; a chip not in this set reads as "off". */
  readonly active: ReadonlySet<T>;
  readonly onToggle: (value: T) => void;
  /** all = true selects every value, all = false clears the set. */
  readonly onSetAll: (all: boolean) => void;
  /** Display text for a value (defaults to the value itself). */
  readonly label?: (value: T) => string;
  /** CSS class carrying the value's colour (defaults to `chip-${value}`). */
  readonly chipClass?: (value: T) => string;
}

export function FilterChips<T extends string>({
  values,
  counts,
  active,
  onToggle,
  onSetAll,
  label = (value) => value,
  chipClass = (value) => `chip-${value}`,
}: FilterChipsProps<T>) {
  const allOn = values.every((value) => active.has(value));
  const noneOn = values.every((value) => !active.has(value));
  return (
    <div className="filters">
      {values.map((value) => (
        <button
          key={value}
          type="button"
          className={`chip ${chipClass(value)} ${active.has(value) ? "" : "chip-off"}`}
          onClick={() => onToggle(value)}
          aria-pressed={active.has(value)}
        >
          {label(value)} <span className="chip-count">{counts.get(value) ?? 0}</span>
        </button>
      ))}
      <span className="filters-all">
        <button
          type="button"
          className="filters-link"
          onClick={() => onSetAll(true)}
          disabled={allOn}
        >
          all
        </button>
        <button
          type="button"
          className="filters-link"
          onClick={() => onSetAll(false)}
          disabled={noneOn}
        >
          none
        </button>
      </span>
    </div>
  );
}
