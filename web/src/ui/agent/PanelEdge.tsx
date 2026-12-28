/**
 * The left edge of a panel at the page's right (the Ask drawer, the code editor's chat), which drags it wider or
 * narrower: the pointer held on it moves the edge, arrow keys move it by a step, and a double click (or Home) puts the
 * default width back. While dragging, the page's text isn't selected and the pointer stays a resize arrow wherever it
 * goes. The panel is the edge's parent.
 */

import { useState } from "preact/hooks";
import { KEY_STEP } from "../../lib/askWidth";

const EDGE = [
  "aa-ask-edge tw:absolute tw:top-0 tw:-left-[5px] tw:z-5 tw:w-[10px] tw:h-full tw:cursor-col-resize tw:touch-none",
  "tw:after:content-[''] tw:after:absolute tw:after:top-0 tw:after:left-[4px] tw:after:w-[2px] tw:after:h-full",
  "tw:after:bg-transparent tw:after:transition-colors tw:hover:after:bg-accent tw:[&.aa-dragging]:after:bg-accent",
  "tw:focus-visible:after:bg-accent tw:[outline:none]",
].join(" ");
/** How each arrow key moves the edge: left makes the panel wider, right narrower. */
const STEPS = new Map([
  ["ArrowLeft", KEY_STEP],
  ["ArrowRight", -KEY_STEP],
]);

interface PanelEdgeProps {
  label: string;
  /** The width it was dragged to; null for the default. */
  width: number | null;
  /** Keeps a width within what the window allows. */
  clamp: (width: number, windowWidth: number) => number;
  onWidth: (width: number | null) => void;
}

export function PanelEdge({ label, width, clamp, onWidth }: PanelEdgeProps) {
  const [isDragging, setDragging] = useState(false);

  const start = (event: PointerEvent) => {
    if (event.button !== 0) return;
    const edge = event.currentTarget as HTMLElement;
    const rightEdge = edge.parentElement?.getBoundingClientRect().right ?? window.innerWidth;
    event.preventDefault();
    edge.setPointerCapture(event.pointerId);
    setDragging(true);
    document.documentElement.style.cursor = "col-resize";
    document.body.style.userSelect = "none";

    const move = (moved: PointerEvent) => onWidth(clamp(rightEdge - moved.clientX, window.innerWidth));
    const stop = () => {
      edge.removeEventListener("pointermove", move);
      edge.removeEventListener("pointerup", stop);
      edge.removeEventListener("pointercancel", stop);
      document.documentElement.style.cursor = "";
      document.body.style.userSelect = "";
      setDragging(false);
    };
    edge.addEventListener("pointermove", move);
    edge.addEventListener("pointerup", stop);
    edge.addEventListener("pointercancel", stop);
  };

  const keys = (event: KeyboardEvent) => {
    const edge = event.currentTarget as HTMLElement;
    const step = STEPS.get(event.key);
    if (event.key === "Home") {
      event.preventDefault();
      onWidth(null);
      return;
    }
    if (step === undefined) return;
    event.preventDefault();
    const drawn = width ?? edge.parentElement?.getBoundingClientRect().width ?? 0;
    onWidth(clamp(drawn + step, window.innerWidth));
  };

  return (
    // biome-ignore lint/a11y/useSemanticElements: a focusable separator is the ARIA pattern for a pane's resize edge
    <div
      class={`${EDGE}${isDragging ? " aa-dragging" : ""}`}
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={width ?? undefined}
      tabindex={0}
      title="Drag to resize · double-click for the default width"
      onPointerDown={start}
      onKeyDown={keys}
      onDblClick={() => onWidth(null)}
    />
  );
}
