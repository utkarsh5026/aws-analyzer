/**
 * Where a drawn graph is in its frame and how far it's zoomed, as numbers (ui/stepfunctions/useGraphView.ts holds
 * them): fitting it, zooming about a point so what's under the pointer stays there, how much one turn of the wheel
 * zooms, and keeping some of the graph in sight however far it's dragged.
 */

export const MOST_ZOOM = 4;
export const LEAST_ZOOM = 0.1;
/** The largest a graph is drawn when it's fitted: life size on the page, larger when it has the whole window. */
export const LIFE_SIZE = 1;
export const FULL_FIT_ZOOM = 1.6;

const FIT_MARGIN = 24;
const TOP_MARGIN = 12;
/** In a frame this narrow the controls in its corner reach the graph's middle, so it starts below them. */
const NARROW_FRAME = 560;
const CONTROLS_ROOM = 44;
const KEPT_IN_SIGHT = 80;
const DRAG_STARTS_PX = 4;
const WHEEL_LINE_PX = 16;
const MOST_WHEEL_ZOOM = 0.25;
const WHEEL_SOFTNESS_PX = 50;

/** A size in pixels: the graph's own, or its frame's. */
export interface Size {
  width: number;
  height: number;
}

export interface Point {
  x: number;
  y: number;
}

/** The graph's top left corner in its frame, and how large it's drawn. */
export interface GraphView extends Point {
  zoom: number;
}

/** A zoom kept from LEAST_ZOOM to MOST_ZOOM. */
export function clampZoom(zoom: number): number {
  return Math.min(MOST_ZOOM, Math.max(LEAST_ZOOM, zoom));
}

/** The zoom that shows the whole graph in its frame, never past `most`. */
export function fitZoom(graph: Size, frame: Size, most: number = LIFE_SIZE): number {
  if (!graph.width || !graph.height || frame.width <= 0 || frame.height <= 0) return 1;
  const fits = Math.min((frame.width - FIT_MARGIN) / graph.width, (frame.height - FIT_MARGIN) / graph.height);
  return clampZoom(Math.min(most, fits));
}

/** The whole graph in the middle of its frame, clear of the controls in a narrow one. */
export function fitted(graph: Size, frame: Size, most: number = LIFE_SIZE): GraphView {
  const above = frame.width < NARROW_FRAME ? CONTROLS_ROOM : 0;
  const room = { width: frame.width, height: frame.height - above };
  const zoom = fitZoom(graph, room, most);
  return {
    zoom,
    x: (room.width - graph.width * zoom) / 2,
    y: above + Math.max(TOP_MARGIN, (room.height - graph.height * zoom) / 2),
  };
}

/** Zoomed by `factor`, with what's at `point` of the frame staying there. */
export function zoomedAt(view: GraphView, factor: number, point: Point): GraphView {
  const zoom = clampZoom(view.zoom * factor);
  const scale = zoom / view.zoom;
  return { zoom, x: point.x - (point.x - view.x) * scale, y: point.y - (point.y - view.y) * scale };
}

function heldBetween(place: number, drawn: number, room: number): number {
  const kept = Math.min(KEPT_IN_SIGHT, drawn, room);
  return Math.min(room - kept, Math.max(kept - drawn, place));
}

/** The view moved back as far as it takes for a part of the graph to stay in its frame. */
export function keptInSight(view: GraphView, graph: Size, frame: Size): GraphView {
  return {
    zoom: view.zoom,
    x: heldBetween(view.x, graph.width * view.zoom, frame.width),
    y: heldBetween(view.y, graph.height * view.zoom, frame.height),
  };
}

/** How much a turn of the wheel zooms: a mouse's notch about a quarter, a trackpad's small steps a little each. */
export function wheelFactor(delta: number, isInLines: boolean): number {
  const pixels = isInLines ? delta * WHEEL_LINE_PX : delta;
  return Math.exp(-MOST_WHEEL_ZOOM * Math.tanh(pixels / WHEEL_SOFTNESS_PX));
}

/** Whether the pointer has gone far enough from where it was pressed to be a drag rather than a click. */
export function isDrag(from: Point, to: Point): boolean {
  return Math.hypot(to.x - from.x, to.y - from.y) >= DRAG_STARTS_PX;
}
