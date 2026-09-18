/**
 * Measures a chart wrapper so the SVG can be laid out in real pixels (text stays legible; no
 * `preserveAspectRatio="none"` stretching). Re-measures on resize; the four-panel grid reflows
 * at narrow widths and the charts follow.
 */

import { useLayoutEffect, useRef, useState, type RefObject } from "react";

export function useMeasuredWidth<T extends HTMLElement>(
  fallback = 320,
): [RefObject<T | null>, number] {
  const ref = useRef<T | null>(null);
  const [width, setWidth] = useState(fallback);

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => {
      const next = Math.floor(element.getBoundingClientRect().width);
      if (next > 0) setWidth(next);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return [ref, width];
}
