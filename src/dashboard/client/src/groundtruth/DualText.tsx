/**
 * Free text (a rationale, a lesson, a goal) with every opaque id annotated by `DualId`, so a
 * human reads George's reasoning in his words and the real names at once.
 */

import { Fragment } from "react";

import { splitOpaqueText } from "../../../groundtruth/opaque-text.js";
import { DualId } from "./DualId.js";

export function DualText({ text }: { readonly text: string }) {
  const segments = splitOpaqueText(text);
  return (
    <>
      {segments.map((segment, index) =>
        segment.kind === "id" ? (
          <DualId key={index} id={segment.id} />
        ) : (
          <Fragment key={index}>{segment.text}</Fragment>
        ),
      )}
    </>
  );
}
