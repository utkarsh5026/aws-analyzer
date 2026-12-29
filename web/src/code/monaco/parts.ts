/**
 * Places in the code for things that aren't code: the notes under a marked line, the page's cards and bars, the lines a
 * suggested change puts in, a pill at a line's end and the toolbar under the selection. Monaco makes room under a line
 * (a view zone) but its text lies over that room and takes the clicks, so what can be clicked is laid over it (an
 * overlay widget) and moved with it; it stays as wide as the code in view however far the code is scrolled sideways.
 */

import type { LinePill, NewLines, Placed } from "../assist";
import { type CodeEditor, monaco } from "./core";

const PILL_TITLES: Record<LinePill["kind"], string> = {
  failing: "Ask the agent why this line fails",
  answered: "Show the answer again",
  opens: "Open its code beside (Ctrl and a click on the line does too)",
};
/** How far past the longest line the code scrolls sideways, so a pill at its end can be read. */
const COLUMNS_FOR_PILLS = 40;
const COLUMNS_USUAL = 4;
const { ContentWidgetPositionPreference: Prefer } = monaco.editor;

/** Something under a line; of several under the same one, the lowest `order` is first. */
export interface Part extends Placed {
  order: number;
}

let numbered = 0;

function newId(what: string): string {
  numbered += 1;
  return `aa-${what}-${numbered}`;
}

/** An element under a line, and the room made for it, which grows and shrinks with it. */
class PlacedPart {
  readonly shell = document.createElement("div");
  private readonly id = newId("part");
  private readonly sizes: ResizeObserver;
  private zone: monaco.editor.IViewZone;
  private zoneId = "";
  private readonly widget: monaco.editor.IOverlayWidget;

  constructor(
    readonly editor: CodeEditor,
    public part: Part,
  ) {
    this.shell.className = "aa-mc-part";
    this.shell.append(part.host);
    this.widget = { getId: () => this.id, getDomNode: () => this.shell, getPosition: () => null };
    this.zone = this.newZone();
    editor.addOverlayWidget(this.widget);
    this.fit();
    this.sizes = new ResizeObserver(() => this.grow());
    this.sizes.observe(this.shell);
  }

  private newZone(): monaco.editor.IViewZone {
    return {
      afterLineNumber: Math.max(0, this.part.line),
      ordinal: this.part.order,
      heightInPx: this.shell.offsetHeight,
      domNode: document.createElement("div"),
      onDomNodeTop: (top) => {
        this.shell.style.top = `${top}px`;
      },
    };
  }

  addZone(zones: monaco.editor.IViewZoneChangeAccessor): void {
    this.zone = this.newZone();
    this.zoneId = zones.addZone(this.zone);
  }

  removeZone(zones: monaco.editor.IViewZoneChangeAccessor): void {
    zones.removeZone(this.zoneId);
  }

  fit(): void {
    const { contentLeft, contentWidth } = this.editor.getLayoutInfo();
    this.shell.style.left = `${contentLeft}px`;
    this.shell.style.width = `${contentWidth}px`;
  }

  private grow(): void {
    const height = this.shell.offsetHeight;
    if (height === this.zone.heightInPx) return;
    this.zone.heightInPx = height;
    this.editor.changeViewZones((zones) => zones.layoutZone(this.zoneId));
  }

  dispose(): void {
    this.sizes.disconnect();
    this.editor.removeOverlayWidget(this.widget);
  }
}

function isSamePlace(one: Part, other: Part): boolean {
  return one.line === other.line && one.order === other.order;
}

/** The parts under the file's lines; one that only moves keeps its element, so words being typed in it stay. */
export class PartsUnder {
  private shown: PlacedPart[] = [];
  private readonly layout: monaco.IDisposable;

  constructor(readonly editor: CodeEditor) {
    this.layout = editor.onDidLayoutChange(() => {
      for (const each of this.shown) each.fit();
    });
  }

  show(parts: Part[]): void {
    const kept = new Map(this.shown.map((each) => [each.part.host, each]));
    this.editor.changeViewZones((zones) => {
      const next = parts.map((part) => {
        const before = kept.get(part.host);
        kept.delete(part.host);
        if (before && isSamePlace(before.part, part)) return before;
        const placed = before ?? new PlacedPart(this.editor, part);
        if (before) before.removeZone(zones);
        placed.part = part;
        placed.addZone(zones);
        return placed;
      });
      for (const gone of kept.values()) {
        gone.removeZone(zones);
        gone.dispose();
      }
      this.shown = next;
    });
  }

  /** The line a page's element is under, null for one that isn't in the code. */
  lineOf(element: HTMLElement): number | null {
    return this.shown.find((each) => each.shell.contains(element))?.part.line ?? null;
  }

  dispose(): void {
    this.layout.dispose();
    for (const each of this.shown) each.dispose();
  }
}

function newLinesDom(editor: CodeEditor, { lines }: NewLines): HTMLElement {
  const box = document.createElement("div");
  box.className = "aa-cm aa-cm-added";
  editor.applyFontInfo(box);
  for (const pieces of lines) {
    const line = document.createElement("div");
    for (const { text, style } of pieces) {
      const span = document.createElement("span");
      span.className = style;
      span.textContent = text;
      line.append(span);
    }
    box.append(line);
  }
  return box;
}

/** A + beside each new line, where its number would be. */
function plusesDom(editor: CodeEditor, { lines }: NewLines): HTMLElement {
  const box = document.createElement("div");
  box.className = "aa-mc-pluses";
  editor.applyFontInfo(box);
  box.append(
    ...lines.map(() => {
      const plus = document.createElement("div");
      plus.textContent = "+";
      return plus;
    }),
  );
  return box;
}

/** The lines a suggested change puts in, which scroll sideways with the code. */
export class LinesAdded {
  private zones: string[] = [];
  private added: NewLines[] = [];

  constructor(readonly editor: CodeEditor) {}

  show(added: NewLines[]): void {
    if (JSON.stringify(added) === JSON.stringify(this.added)) return;
    this.added = added;
    this.draw();
  }

  /** Draws them again, as after the size of the code changed. */
  draw(): void {
    const { added } = this;
    if (!added.length && !this.zones.length) return;
    this.editor.changeViewZones((zones) => {
      for (const id of this.zones) zones.removeZone(id);
      this.zones = added.map((each) =>
        zones.addZone({
          afterLineNumber: Math.max(0, each.after),
          ordinal: 0,
          heightInLines: each.lines.length,
          domNode: newLinesDom(this.editor, each),
          marginDomNode: plusesDom(this.editor, each),
        }),
      );
    });
  }
}

/** The pills after each line that has something to answer. */
export class LinePills {
  private widgets: monaco.editor.IContentWidget[] = [];
  private shown = "[]";

  constructor(
    readonly editor: CodeEditor,
    readonly onPill: (pill: LinePill) => void,
  ) {}

  show(pills: LinePill[]): void {
    const now = JSON.stringify(pills);
    if (now === this.shown) return;
    this.shown = now;
    for (const widget of this.widgets) this.editor.removeContentWidget(widget);
    const lines = [...new Set(pills.map((pill) => pill.line))];
    this.widgets = lines.map((line) =>
      this.widgetOf(
        line,
        pills.filter((pill) => pill.line === line),
      ),
    );
    for (const widget of this.widgets) this.editor.addContentWidget(widget);
    this.editor.updateOptions({ scrollBeyondLastColumn: pills.length ? COLUMNS_FOR_PILLS : COLUMNS_USUAL });
  }

  private buttonOf(pill: LinePill): HTMLElement {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `aa-cm-pill aa-cm-pill-${pill.kind}`;
    button.textContent = pill.text;
    button.title = PILL_TITLES[pill.kind];
    button.addEventListener("click", () => this.onPill(pill));
    return button;
  }

  private widgetOf(lineNumber: number, pills: LinePill[]): monaco.editor.IContentWidget {
    const shell = document.createElement("div");
    shell.className = "aa-mc-pills";
    shell.append(...pills.map((pill) => this.buttonOf(pill)));
    const id = newId("pills");
    const column = this.editor.getModel()?.getLineMaxColumn(lineNumber) ?? 1;
    return {
      suppressMouseDown: true,
      getId: () => id,
      getDomNode: () => shell,
      getPosition: () => ({ position: { lineNumber, column }, preference: [Prefer.EXACT] }),
    };
  }
}

/** The toolbar under the lines selected. */
export class SelectionBar {
  private widget: monaco.editor.IContentWidget | null = null;
  private bar: Placed | null = null;

  constructor(readonly editor: CodeEditor) {}

  show(bar: Placed | null): void {
    const isSameHost = bar?.host === this.bar?.host;
    if (this.widget && !isSameHost) {
      this.editor.removeContentWidget(this.widget);
      this.widget = null;
    }
    this.bar = bar;
    if (!bar) return;
    if (this.widget) this.editor.layoutContentWidget(this.widget);
    else {
      this.widget = this.widgetOf(bar.host);
      this.editor.addContentWidget(this.widget);
    }
  }

  private widgetOf(host: HTMLElement): monaco.editor.IContentWidget {
    const id = newId("bar");
    return {
      allowEditorOverflow: true,
      getId: () => id,
      getDomNode: () => host,
      getPosition: () =>
        this.bar && {
          position: { lineNumber: this.bar.line, column: 1 },
          preference: [Prefer.BELOW, Prefer.ABOVE],
        },
    };
  }
}
