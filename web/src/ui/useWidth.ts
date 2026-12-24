/**
 * The width of an element as it's drawn, kept up to date as the page resizes, for a chart that draws in pixels.
 */

import type { RefObject } from "preact";
import { useLayoutEffect, useRef, useState } from "preact/hooks";

/** An element's width in pixels (0 until it's drawn), for a ref something else holds too. */
export function useWidthOf<T extends Element>(ref: RefObject<T | null>): number {
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    setWidth(element.getBoundingClientRect().width);
    const watcher = new ResizeObserver(([entry]) => {
      if (entry) setWidth(entry.contentRect.width);
    });
    watcher.observe(element);
    return () => watcher.disconnect();
  }, []);
  return width;
}

/** A ref to put on an element, and its width in pixels (0 until it's drawn). */
export function useWidth<T extends Element>(): [RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  return [ref, useWidthOf(ref)];
}
