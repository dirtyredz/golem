/**
 * A small controlled search input with a clear affordance. Shared by Logs and Decisions; the owner
 * holds the query string and applies it. Pure presentation — filtering happens in the panel.
 */

export interface SearchBoxProps {
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly placeholder?: string;
  /** Optional short note (e.g. a match count) shown when a query is present. */
  readonly note?: string;
}

export function SearchBox({ value, onChange, placeholder = "search…", note }: SearchBoxProps) {
  return (
    <div className="search">
      <input
        type="search"
        className="search-input"
        value={value}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
        aria-label={placeholder}
      />
      {value ? (
        <button
          type="button"
          className="search-clear"
          onClick={() => onChange("")}
          aria-label="clear search"
        >
          ×
        </button>
      ) : null}
      {value && note ? <span className="search-note muted">{note}</span> : null}
    </div>
  );
}
