/**
 * The page's colours as a Monaco theme. Monaco wants plain hex, so each colour variable (`--code-*`, `--ink`, ...) is
 * worked out where the editor is drawn, which is where the reader's theme sets it, and again whenever that changes.
 * Monaco has one theme at a time, and so does the page.
 */

import { monaco } from "./core";

const THEME = "aa-page";
const HALF = 128;

/** Lezer's classes in the order styles/base.css colours them: of a piece's several, the last is what it's drawn as. */
const TOKENS = [
  "tok-keyword",
  "tok-bool",
  "tok-atom",
  "tok-variableName",
  "tok-string",
  "tok-string2",
  "tok-url",
  "tok-number",
  "tok-comment",
  "tok-propertyName",
  "tok-function",
  "tok-operator",
  "tok-typeName",
  "tok-className",
  "tok-namespace",
  "tok-meta",
  "tok-macroName",
  "tok-invalid",
];
const DEFINED = "-defined";
const DEFINITION = "tok-definition";
const BOLD_FROM = 600;

/** The colours of lines marked in the scroll bar and on the map of the file. */
export const RULER = { failing: "aa.failing", warn: "aa.warn", picked: "aa.picked" } as const;

const mix = (colour: string, share: number, ground = "transparent") =>
  `color-mix(in srgb, var(--${colour}) ${share}%, ${ground})`;

const PARTS: Record<string, string> = {
  "editor.background": "var(--surface)",
  "editor.foreground": "var(--ink)",
  "editorGutter.background": "var(--paper)",
  "editorLineNumber.foreground": "var(--muted)",
  "editorLineNumber.activeForeground": "var(--accent-deep)",
  "editorCursor.foreground": "var(--accent)",
  "editor.lineHighlightBackground": mix("accent-soft", 45),
  "editor.lineHighlightBorder": "transparent",
  "editor.selectionBackground": "var(--code-found)",
  "editor.inactiveSelectionBackground": mix("code-found", 70),
  "editor.wordHighlightBackground": mix("code-found", 45),
  "editor.wordHighlightStrongBackground": mix("code-found", 45),
  "editor.wordHighlightTextBackground": mix("code-found", 45),
  "editor.findMatchBackground": "var(--code-found)",
  "editor.findMatchBorder": "var(--accent)",
  "editor.findMatchHighlightBackground": mix("code-found", 60),
  "editor.rangeHighlightBackground": mix("accent-soft", 45),
  "editor.hoverHighlightBackground": mix("code-found", 45),
  "editor.foldBackground": mix("accent-soft", 45),
  "editorBracketMatch.background": "var(--accent-soft)",
  "editorBracketMatch.border": "transparent",
  "editorIndentGuide.background1": "var(--line)",
  "editorIndentGuide.activeBackground1": "var(--line-2)",
  "editorStickyScroll.background": "var(--paper)",
  "editorStickyScrollGutter.background": "var(--paper)",
  "editorStickyScroll.border": "var(--line)",
  "editorStickyScrollHover.background": "var(--accent-soft)",
  "editorWidget.background": "var(--surface)",
  "editorWidget.foreground": "var(--ink)",
  "editorWidget.border": "var(--line-2)",
  "editorHoverWidget.background": "var(--surface)",
  "editorHoverWidget.foreground": "var(--ink)",
  "editorHoverWidget.border": "var(--line-2)",
  "editorOverviewRuler.border": "transparent",
  "quickInput.background": "var(--surface)",
  "quickInput.foreground": "var(--ink)",
  "quickInputList.focusBackground": "var(--accent-soft)",
  "quickInputList.focusForeground": "var(--ink)",
  "widget.shadow": mix("ink", 18),
  "input.background": "var(--paper)",
  "input.foreground": "var(--ink)",
  "input.border": "var(--line-2)",
  "input.placeholderForeground": "var(--muted)",
  "inputOption.activeBackground": "var(--accent-soft)",
  "inputOption.activeForeground": "var(--accent-deep)",
  "inputOption.activeBorder": "transparent",
  "inputValidation.errorBackground": "var(--bad-soft)",
  "inputValidation.errorBorder": "var(--bad)",
  errorForeground: "var(--bad)",
  focusBorder: "var(--accent)",
  "icon.foreground": "var(--ink)",
  "toolbar.hoverBackground": "var(--paper-2)",
  "scrollbar.shadow": mix("ink", 18),
  "scrollbarSlider.background": mix("ink", 14),
  "scrollbarSlider.hoverBackground": mix("ink", 24),
  "scrollbarSlider.activeBackground": mix("ink", 32),
  "minimap.background": "var(--surface)",
  [RULER.failing]: "var(--bad)",
  [RULER.warn]: "var(--warn)",
  [RULER.picked]: "var(--accent)",
};

/** The scope a piece's classes are drawn as: 'tok-variableName tok-function' -> 'tok-function'. */
export function scopeOf(style: string): string {
  if (!style) return "";
  const classes = style.split(" ");
  const drawn = TOKENS.findLast((token) => classes.includes(token)) ?? "";
  return drawn && classes.includes(DEFINITION) ? drawn + DEFINED : drawn;
}

/** What CSS draws a class or a colour as, read from an element put where the code is. */
class Probe {
  private readonly box = document.createElement("div");
  private readonly text = document.createElement("span");
  private readonly pen: CanvasRenderingContext2D | null;

  constructor(within: HTMLElement) {
    this.box.className = "aa-cm";
    this.box.style.cssText = "position:absolute;visibility:hidden";
    this.box.append(this.text);
    within.append(this.box);
    const canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = 1;
    this.pen = canvas.getContext("2d", { willReadFrequently: true });
  }

  private hex(colour: string): string {
    if (!this.pen) return "#000000";
    this.pen.clearRect(0, 0, 1, 1);
    this.pen.fillStyle = colour;
    this.pen.fillRect(0, 0, 1, 1);
    const values = [...this.pen.getImageData(0, 0, 1, 1).data];
    return `#${values.map((value) => value.toString(16).padStart(2, "0")).join("")}`;
  }

  colour(colour: string): string {
    this.text.className = "";
    this.text.style.cssText = `color:${colour}`;
    return this.hex(getComputedStyle(this.text).color);
  }

  rule(token: string, classes: string): monaco.editor.ITokenThemeRule {
    this.text.className = classes;
    this.text.style.cssText = "";
    const drawn = getComputedStyle(this.text);
    const styles = [
      drawn.fontStyle === "italic" ? "italic" : "",
      Number(drawn.fontWeight) >= BOLD_FROM ? "bold" : "",
      drawn.textDecorationLine === "underline" ? "underline" : "",
    ];
    return { token, foreground: this.hex(drawn.color).slice(1, 7), fontStyle: styles.filter(Boolean).join(" ") };
  }

  done(): void {
    this.box.remove();
  }
}

function isDark(hex: string): boolean {
  const [red = 0, green = 0, blue = 0] = [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16));
  return (red * 299 + green * 587 + blue * 114) / 1000 < HALF;
}

let drawnIn = "";

/** Draws every Monaco editor in the colours `within` has now. */
export function takeColours(within: HTMLElement): void {
  const probe = new Probe(within);
  const colors = Object.fromEntries(Object.entries(PARTS).map(([part, colour]) => [part, probe.colour(colour)]));
  const rules = TOKENS.flatMap((token) => [
    probe.rule(token, token),
    probe.rule(token + DEFINED, `${token} ${DEFINITION}`),
  ]);
  probe.done();
  const now = JSON.stringify([colors, rules]);
  if (now === drawnIn) return;
  drawnIn = now;
  const base = isDark(colors["editor.background"] ?? "") ? "vs-dark" : "vs";
  monaco.editor.defineTheme(THEME, { base, inherit: true, colors, rules });
  monaco.editor.setTheme(THEME);
}

/** Calls `onChange` when the reader's theme or size, or the page's own colours, change around `within`. */
export function watchLook(within: HTMLElement, onChange: () => void): () => void {
  const watcher = new MutationObserver(onChange);
  const themed = within.closest(".aa-cm-box") ?? within;
  watcher.observe(themed, { attributes: true, attributeFilter: ["style", "data-code-theme"] });
  watcher.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "data-scheme"] });
  return () => watcher.disconnect();
}
