import { useEffect, useRef, useState } from "react";

export interface Size {
  width: number;
  height: number;
}

/**
 * Tracks an element's content-box size.
 *
 * Panels are resizable, so anything that draws in absolute pixels — SVG
 * graphs, canvases — has to read its box rather than assume one. Chart.tsx
 * does the same thing inline for lightweight-charts, which owns its own
 * imperative resize path; this is the declarative version for everything else.
 */
export function useElementSize<T extends HTMLElement>(): [
  React.RefObject<T>,
  Size,
] {
  const ref = useRef<T>(null);
  const [size, setSize] = useState<Size>({ width: 0, height: 0 });

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const ro = new ResizeObserver((entries) => {
      const box = entries[0]?.contentRect;
      if (!box) return;
      setSize((prev) =>
        // ResizeObserver reports sub-pixel changes on any reflow; rounding
        // keeps this from re-rendering the tree on every scrollbar twitch.
        Math.round(prev.width) === Math.round(box.width) &&
        Math.round(prev.height) === Math.round(box.height)
          ? prev
          : { width: box.width, height: box.height }
      );
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return [ref, size];
}
