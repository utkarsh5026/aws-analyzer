/**
 * The whole file in small down the editor's right edge: a bar per line as long as the line, the picked lines and the
 * ones that failed in colour, the lines Ctrl F found behind them, and the part in view shaded. A click or a drag scrolls there. It's one SVG path per
 * colour, so a file of thousands of lines costs five elements and the page's theme colours it. An editor under NARROW pixels
 * wide (a second file beside the first) keeps the room for its code. It's off until the reader turns it on, since it
 * reads every line of the file again whenever something in it is marked.
 */

import type { EditorState, Extension } from "@codemirror/state";
import { EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import { failingIn, pickedIn } from "./assist";
import { foundMatches } from "./find";

const SVG = "http://www.w3.org/2000/svg";
const WIDTH = 84;
const NARROW = 640;
const LINE_HEIGHT = 5;
const BAR_HEIGHT = 3;
const CHARACTERS_ACROSS = 96;
const TOP = 6;

interface Bars {
  plain: string;
  picked: string;
  failing: string;
  found: string;
}

function barsOf(state: EditorState): Bars {
  const picked = pickedIn(state);
  const failing = failingIn(state);
  const found = new Set(foundMatches(state).map((match) => state.doc.lineAt(match.from).number));
  const bars: Bars = { plain: "", picked: "", failing: "", found: "" };
  let number = 0;
  for (const text of state.doc.iterLines()) {
    number += 1;
    const from = text.length - text.trimStart().length;
    const long = Math.min(CHARACTERS_ACROSS, text.length) - from;
    if (long <= 0) continue;
    const isPicked = picked !== null && number >= picked.first && number <= picked.last;
    const kind = failing.has(number) ? "failing" : isPicked ? "picked" : "plain";
    if (found.has(number)) {
      bars.found += `M0 ${(number - 1) * LINE_HEIGHT - 1}h${CHARACTERS_ACROSS}v${LINE_HEIGHT}h${-CHARACTERS_ACROSS}z`;
    }
    bars[kind] += `M${from} ${(number - 1) * LINE_HEIGHT}h${long}v${BAR_HEIGHT}h${-long}z`;
  }
  return bars;
}

function shape(name: string, kind: string): SVGElement {
  const made = document.createElementNS(SVG, name);
  made.setAttribute("class", `aa-cm-map-${kind}`);
  return made;
}

class Minimap {
  readonly dom = document.createElement("div");
  readonly svg = shape("svg", "file");
  readonly seen = document.createElement("div");
  readonly paths = {
    plain: shape("path", "plain"),
    picked: shape("path", "picked"),
    failing: shape("path", "failing"),
    found: shape("path", "found"),
  };
  readonly onScroll = () => this.place();

  constructor(readonly view: EditorView) {
    this.dom.className = "aa-cm-map";
    this.dom.setAttribute("aria-hidden", "true");
    this.seen.className = "aa-cm-map-seen";
    this.svg.setAttribute("preserveAspectRatio", "none");
    this.svg.append(this.paths.found, this.paths.plain, this.paths.picked, this.paths.failing);
    this.dom.append(this.seen, this.svg);
    view.dom.append(this.dom);
    this.dom.addEventListener("pointerdown", (event) => this.drag(event));
    view.scrollDOM.addEventListener("scroll", this.onScroll, { passive: true });
    this.draw();
  }

  update(update: ViewUpdate) {
    const isMarkedAnew =
      pickedIn(update.state) !== pickedIn(update.startState) ||
      update.transactions.some((transaction) => transaction.effects.length > 0);
    if (update.docChanged || isMarkedAnew) this.draw();
    else if (update.geometryChanged) this.place();
  }

  draw() {
    const { state } = this.view;
    const bars = barsOf(state);
    this.svg.setAttribute("viewBox", `0 0 ${CHARACTERS_ACROSS} ${state.doc.lines * LINE_HEIGHT}`);
    for (const kind of ["plain", "picked", "failing", "found"] as const) this.paths[kind].setAttribute("d", bars[kind]);
    this.place();
  }

  /** The map's height: a line each, or all that fit when the file is longer than the editor. */
  height(view: EditorView): number {
    return Math.min(view.state.doc.lines * LINE_HEIGHT, view.scrollDOM.clientHeight - 2 * TOP);
  }

  place() {
    this.view.requestMeasure({
      key: this,
      read: (view) => {
        const { scrollTop, clientHeight, offsetTop } = view.scrollDOM;
        const whole = Math.max(1, view.contentHeight);
        const height = this.height(view);
        const from = Math.min(1, scrollTop / whole);
        const share = Math.min(1 - from, clientHeight / whole);
        const width = view.dom.clientWidth < NARROW ? 0 : WIDTH;
        return { width, height, offsetTop, from: from * height, tall: share * height };
      },
      write: ({ width, height, offsetTop, from, tall }) => {
        this.view.dom.style.setProperty("--aa-cm-map", `${width}px`);
        this.dom.hidden = width === 0;
        this.dom.style.top = `${offsetTop}px`;
        this.svg.style.height = `${height}px`;
        this.seen.style.top = `${TOP + from}px`;
        this.seen.style.height = `${tall}px`;
      },
    });
  }

  drag(event: PointerEvent) {
    event.preventDefault();
    const to = (at: PointerEvent) => {
      const box = this.svg.getBoundingClientRect();
      const share = (at.clientY - box.top) / Math.max(1, box.height);
      const { scrollDOM, contentHeight } = this.view;
      scrollDOM.scrollTop = share * contentHeight - scrollDOM.clientHeight / 2;
    };
    const stop = () => {
      window.removeEventListener("pointermove", to);
      window.removeEventListener("pointerup", stop);
    };
    window.addEventListener("pointermove", to);
    window.addEventListener("pointerup", stop);
    to(event);
  }

  destroy() {
    this.view.scrollDOM.removeEventListener("scroll", this.onScroll);
    this.dom.remove();
    this.view.dom.style.removeProperty("--aa-cm-map");
  }
}

const MINIMAP_THEME = EditorView.theme({
  "& .cm-scroller": { marginRight: "var(--aa-cm-map, 0px)" },
  ".aa-cm-map": {
    position: "absolute",
    right: "0",
    bottom: "0",
    width: `${WIDTH}px`,
    boxSizing: "border-box",
    padding: `${TOP}px 6px`,
    borderLeft: "1px solid var(--line)",
    backgroundColor: "var(--surface)",
    cursor: "pointer",
    overflow: "hidden",
  },
  ".aa-cm-map[hidden]": { display: "none" },
  ".aa-cm-map-file": { position: "relative", display: "block", width: "100%" },
  ".aa-cm-map-seen": {
    position: "absolute",
    left: "0",
    right: "0",
    backgroundColor: "var(--accent-soft)",
    opacity: ".7",
  },
  ".aa-cm-map-plain": { fill: "color-mix(in srgb, var(--ink) 26%, transparent)" },
  ".aa-cm-map-picked": { fill: "var(--accent)" },
  ".aa-cm-map-failing": { fill: "var(--bad)" },
  ".aa-cm-map-found": { fill: "var(--code-found)" },
});

export function minimap(): Extension {
  return [ViewPlugin.fromClass(Minimap), MINIMAP_THEME];
}
