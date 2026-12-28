/**
 * The function or class the code in view belongs to, kept at the top of the editor once its own line has scrolled away
 * (at most MOST_KEPT, the outermost first), each a click back to its line; and what the file says about the name the
 * mouse rests on: the line that defines it, how often it's used, and the AWS call its line makes.
 */

import type { EditorState, Extension } from "@codemirror/state";
import { EditorView, hoverTooltip, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import type { LineMark } from "../api/code";
import { pathAt } from "./outline";
import { factsOf, lineInColour, nameAt, piecesDom, textOf, wholeTree } from "./reading";

const MOST_KEPT = 2;
const HOVER_MS = 450;

/** The definitions the line at the top of the view is inside, whose own lines are above it. */
function keptAt(view: EditorView): number[] {
  const top = view.scrollDOM.getBoundingClientRect().top - view.documentTop;
  if (top <= 0) return [];
  const kept: number[] = [];
  for (let row = 0; row < MOST_KEPT; row += 1) {
    const block = view.lineBlockAtHeight(top + (row + 0.5) * view.defaultLineHeight);
    const line = view.state.doc.lineAt(block.from);
    const start = line.from + (line.text.length - line.text.trimStart().length);
    const inside = pathAt(wholeTree(view.state), textOf(view.state), start).filter(
      (step) => step.isDefinition && step.line < line.number,
    );
    const next = inside[row];
    if (!next) break;
    kept.push(next.line);
  }
  return kept;
}

class KeptHeaders {
  readonly dom = document.createElement("div");
  shown = "";
  readonly onScroll = () => this.place();

  constructor(readonly view: EditorView) {
    this.dom.className = "aa-cm-kept";
    view.dom.append(this.dom);
    view.scrollDOM.addEventListener("scroll", this.onScroll, { passive: true });
    this.place();
  }

  update(update: ViewUpdate) {
    if (update.docChanged) this.shown = "";
    if (update.docChanged || update.geometryChanged || update.viewportChanged) this.place();
  }

  place() {
    this.view.requestMeasure({
      key: this,
      read: (view) => ({
        kept: keptAt(view),
        top: view.scrollDOM.offsetTop,
        gutters: view.dom.querySelector<HTMLElement>(".cm-gutters")?.offsetWidth ?? 0,
      }),
      write: ({ kept, top, gutters }) => {
        this.dom.style.top = `${top}px`;
        this.dom.style.setProperty("--aa-kept-from", `${gutters}px`);
        this.draw(kept);
      },
    });
  }

  draw(kept: number[]) {
    const now = kept.join();
    if (now === this.shown) return;
    this.shown = now;
    this.dom.replaceChildren(
      ...kept.map((number) => {
        const row = document.createElement("button");
        row.type = "button";
        row.title = `Go to line ${number}`;
        const at = document.createElement("span");
        at.textContent = String(number);
        row.append(at, piecesDom(lineInColour(this.view.state, number)));
        row.addEventListener("click", () => {
          const position = this.view.state.doc.line(number).from;
          this.view.dispatch({ effects: EditorView.scrollIntoView(position, { y: "start" }) });
        });
        return row;
      }),
    );
  }

  destroy() {
    this.view.scrollDOM.removeEventListener("scroll", this.onScroll);
    this.dom.remove();
  }
}

function said(text: string, name = ""): HTMLElement {
  const line = document.createElement("p");
  line.textContent = text;
  if (name) line.className = name;
  return line;
}

function usedWords(uses: number): string {
  return uses > 1 ? `named ${uses.toLocaleString("en-US")} times in this file` : "named only here in this file";
}

/** What there is to say about the place the mouse rests on; null when that's nothing. */
function hoverCard(state: EditorState, position: number, marks: LineMark[], canAsk: boolean): HTMLElement | null {
  const facts = factsOf(state, position);
  const number = state.doc.lineAt(position).number;
  const calls = marks.filter((mark) => mark.kind === "aws" && mark.line === number);
  if (!facts && !calls.length) return null;
  const card = document.createElement("div");
  card.className = "aa-cm-hover";
  if (facts) {
    card.append(piecesDom(lineInColour(state, facts.line, true)));
    const where = facts.isDefined ? `Defined on line ${facts.line}` : `First named on line ${facts.line}`;
    card.append(said(`${where} · ${usedWords(facts.uses)}`));
  }
  for (const call of calls) card.append(said(`${call.label}: ${call.detail}`));
  if (facts && canAsk) card.append(said("Ctrl click to see every place that uses it", "aa-cm-hover-hint"));
  return card;
}

const HEADERS_THEME = EditorView.theme({
  ".aa-cm-kept": {
    position: "absolute",
    left: "0",
    right: "var(--aa-cm-map, 0px)",
    zIndex: "205",
    boxShadow: "0 1px 0 var(--line), 0 6px 12px -10px rgb(0 0 0 / .4)",
  },
  ".aa-cm-kept button": {
    display: "block",
    width: "100%",
    padding: "0",
    border: "0",
    backgroundColor: "var(--paper)",
    color: "var(--ink)",
    font: "inherit",
    fontFamily: "var(--mono)",
    lineHeight: "1.6",
    textAlign: "left",
    whiteSpace: "pre",
    overflow: "hidden",
    cursor: "pointer",
  },
  ".aa-cm-kept button:hover": { backgroundColor: "var(--accent-soft)" },
  ".aa-cm-kept button > span": {
    display: "inline-block",
    boxSizing: "border-box",
    width: "calc(var(--aa-kept-from) + 6px)",
    paddingRight: "26px",
    textAlign: "right",
    color: "var(--muted)",
  },
  ".aa-cm-kept code": { font: "inherit", background: "none", padding: "0" },
  ".aa-cm-hover": {
    maxWidth: "56ch",
    padding: "8px 12px",
    border: "1px solid var(--line-2)",
    borderRadius: "9px",
    backgroundColor: "var(--surface)",
    color: "var(--ink)",
    boxShadow: "0 10px 30px rgb(0 0 0 / .14)",
    font: ".8rem/1.5 var(--sans)",
  },
  ".aa-cm-hover code": {
    display: "block",
    marginBottom: "4px",
    padding: "0",
    background: "none",
    fontFamily: "var(--mono)",
    whiteSpace: "pre-wrap",
    overflowWrap: "anywhere",
  },
  ".aa-cm-hover p": { margin: "0" },
  ".aa-cm-hover-hint": { color: "var(--muted)" },
});

/** The headers kept in view and the details on hover; `canAsk` says whether a name can be looked up (Python's can). */
export function headersAndHover(marksIn: (state: EditorState) => LineMark[], canAsk: () => boolean): Extension {
  const hover = hoverTooltip(
    (view, position) => {
      const found = nameAt(view.state, position);
      if (!found) return null;
      const card = hoverCard(view.state, position, marksIn(view.state), canAsk());
      return card ? { pos: found.from, end: found.to, above: true, create: () => ({ dom: card }) } : null;
    },
    { hoverTime: HOVER_MS },
  );
  return [ViewPlugin.fromClass(KeptHeaders), hover, HEADERS_THEME];
}
