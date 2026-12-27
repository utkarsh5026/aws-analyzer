/**
 * A layer of Nim: an <svg> box of its own on the 120-unit grid, which a browser can move on its compositor.
 */

import type { ComponentChildren } from "preact";

interface LayerProps {
  name: string;
  at?: number;
  children: ComponentChildren;
}

export function Layer({ name, at = 0, children }: LayerProps) {
  return (
    <svg class={`aa-nim-${name}`} style={{ "--aa-wait": `${at}s` }} viewBox="0 0 120 120" aria-hidden="true">
      {children}
    </svg>
  );
}
