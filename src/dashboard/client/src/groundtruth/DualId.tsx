/**
 * Renders one opaque id in the dual view: `entity_7` (what George says) `= creeper` (what it is),
 * with a tooltip naming the lessons George has about it. Unknown ids show `= ?`.
 */

import type { OpaqueId } from "../../../../adapter/index.js";
import { useDualView } from "./use-dual-view.js";

export function DualId({ id }: { readonly id: OpaqueId }) {
  const view = useDualView()(id);
  const known = view.lessons.length > 0;
  const title = known
    ? `George: ${view.lessons.join(", ")}`
    : "George has no lesson about this yet";
  return (
    <span className={`dual ${known ? "dual-known" : ""}`} title={title}>
      <code className="dual-opaque">{view.id}</code>
      <span className="dual-real">= {view.real ?? "?"}</span>
    </span>
  );
}
