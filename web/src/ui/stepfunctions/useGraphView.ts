/**
 * Moving and zooming a graph in its frame (lib/graphView.ts has the sums). It can be dragged from anywhere, a state
 * included: a press becomes a drag once the pointer moves, and only a press that didn't is a click. Until it's moved it
 * stays fitted as its frame changes size; after that, what's in the middle stays there. On the page the wheel scrolls
 * the page and Ctrl zooms; with the whole window (`isFull`), where there's nothing to scroll, the wheel zooms.
 */

import type { RefObject } from "preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import {
  FULL_FIT_ZOOM,
  fitted,
  type GraphView,
  isDrag,
  keptInSight,
  LIFE_SIZE,
  type Point,
  type Size,
  wheelFactor,
  zoomedAt,
} from "../../lib/graphView";

/** What a press in the frame doesn't drag the graph from. */
const CONTROLS = ".aa-sfn-zoom";

type Frame = RefObject<HTMLDivElement | null>;

function sizeOf(element: Element): Size {
  const { width, height } = element.getBoundingClientRect();
  return { width, height };
}

export interface MovedView {
  view: GraphView;
  refit: () => void;
  moveBy: (dx: number, dy: number) => void;
  /** Zooms about a point of the frame, its middle when none is given. */
  zoomBy: (factor: number, at?: Point) => void;
}

export function useGraphView(graph: Size, frame: Frame, isFull: boolean): MovedView {
  const [view, setView] = useState<GraphView>({ zoom: 1, x: 0, y: 0 });
  const isMoved = useRef(false);
  const most = isFull ? FULL_FIT_ZOOM : LIFE_SIZE;
  const refit = () => {
    if (!frame.current) return;
    isMoved.current = false;
    setView(fitted(graph, sizeOf(frame.current), most));
  };
  const change = (next: (now: GraphView, size: Size) => GraphView) => {
    if (!frame.current) return;
    const size = sizeOf(frame.current);
    isMoved.current = true;
    setView((now) => keptInSight(next(now, size), graph, size));
  };
  useLayoutEffect(refit, [graph, isFull]);
  useLayoutEffect(() => {
    const element = frame.current;
    if (!element) return;
    let before = sizeOf(element);
    const watcher = new ResizeObserver(() => {
      const size = sizeOf(element);
      const [dx, dy] = [(size.width - before.width) / 2, (size.height - before.height) / 2];
      before = size;
      if (!isMoved.current) refit();
      else if (dx || dy) change((now) => ({ ...now, x: now.x + dx, y: now.y + dy }));
    });
    watcher.observe(element);
    return () => watcher.disconnect();
  }, [graph, isFull]);
  return {
    view,
    refit,
    moveBy: (dx, dy) => change((now) => ({ ...now, x: now.x + dx, y: now.y + dy })),
    zoomBy: (factor, at) =>
      change((now, size) => zoomedAt(now, factor, at ?? { x: size.width / 2, y: size.height / 2 })),
  };
}

/** The wheel zooms where the pointer is: with Ctrl or a pinch on the page, by itself with the whole window. */
export function useWheelZoom(frame: Frame, isFull: boolean, zoomBy: MovedView["zoomBy"]): void {
  const zoom = useRef(zoomBy);
  zoom.current = zoomBy;
  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    const onWheel = (event: WheelEvent) => {
      if (!(isFull || event.ctrlKey || event.metaKey)) return;
      event.preventDefault();
      const box = element.getBoundingClientRect();
      const factor = wheelFactor(event.deltaY, event.deltaMode === WheelEvent.DOM_DELTA_LINE);
      zoom.current(factor, { x: event.clientX - box.left, y: event.clientY - box.top });
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  }, [isFull]);
}

/** The frame's handlers that drag the graph, and whether it's being dragged. */
export function useGraphDrag(moveBy: MovedView["moveBy"]) {
  const last = useRef<Point | null>(null);
  const hasDragged = useRef(false);
  const [isDragging, setIsDragging] = useState(false);
  const drop = () => {
    last.current = null;
    setIsDragging(false);
  };
  const handlers = {
    onPointerDown: (event: PointerEvent) => {
      hasDragged.current = false;
      if (event.button !== 0 || (event.target as Element).closest(CONTROLS)) return;
      last.current = { x: event.clientX, y: event.clientY };
    },
    onPointerMove: (event: PointerEvent) => {
      const from = last.current;
      const to = { x: event.clientX, y: event.clientY };
      if (!from) return;
      if (!event.buttons) return drop();
      if (!hasDragged.current) {
        if (!isDrag(from, to)) return;
        hasDragged.current = true;
        setIsDragging(true);
        (event.currentTarget as Element).setPointerCapture(event.pointerId);
      }
      last.current = to;
      moveBy(to.x - from.x, to.y - from.y);
    },
    onPointerUp: drop,
    onPointerCancel: drop,
    onClickCapture: (event: MouseEvent) => {
      if (!hasDragged.current || (event.target as Element).closest(CONTROLS)) return;
      hasDragged.current = false;
      event.stopPropagation();
    },
  };
  return { isDragging, handlers };
}
