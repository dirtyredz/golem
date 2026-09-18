import type { ReactNode } from "react";

/** One metric area inside the Stats panel: a small-caps heading, an optional right-side note. */
export function StatSection({
  title,
  note,
  children,
}: {
  readonly title: string;
  readonly note?: ReactNode | undefined;
  readonly children: ReactNode;
}) {
  return (
    <section className="stat-section">
      <div className="stat-section-head">
        <h3>{title}</h3>
        {note !== undefined ? <span className="stat-section-note">{note}</span> : null}
      </div>
      {children}
    </section>
  );
}
