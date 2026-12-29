/**
 * What the code's marks (.../code/marks) draw in both editors: the notes under a line, as elements whose words go in as
 * text, and which mark a line's gutter shows when it has several.
 */

import type { LineMark } from "../api/code";

const CM_NOTE = [
  "aa-cm-note tw:max-w-[72ch] tw:py-1.5 tw:px-2.5 tw:border tw:border-line-2 tw:rounded-lg tw:bg-paper",
  "tw:[font:.8rem/1.5_var(--sans)] tw:whitespace-normal tw:text-ink",
  "tw:[:where(&).aa-cm-note-warn]:[background:color-mix(in_srgb,var(--warn)_10%,var(--surface))]",
  "tw:[:where(&).aa-cm-note-warn]:[border-color:color-mix(in_srgb,var(--warn)_35%,var(--surface))]",
].join(" ");
const CM_DOT = [
  "aa-cm-dot tw:[.aa-cm-note_&]:inline-block tw:[.aa-cm-note_&]:w-[7px] tw:[.aa-cm-note_&]:h-[7px]",
  "tw:[.aa-cm-note_&]:mr-[7px] tw:[.aa-cm-note_&]:rounded-[50%] tw:[.aa-cm-note_&]:bg-muted",
  "tw:[.aa-cm-note_&]:[vertical-align:.1em] tw:[.aa-cm-note-warn_&]:bg-warn",
].join(" ");
const NOTE_KINDS = new Set(["warn", "info"]);
const GUTTER_ORDER: LineMark["kind"][] = ["warn", "aws", "info"];

/** The marks with something to say under their line. */
export function notesAmong(marks: LineMark[]): LineMark[] {
  return marks.filter((mark) => NOTE_KINDS.has(mark.kind));
}

export function gutterKind(marks: LineMark[]): LineMark["kind"] {
  const kinds = new Set(marks.map((mark) => mark.kind));
  return GUTTER_ORDER.find((each) => kinds.has(each)) ?? "info";
}

/** Each marked line's marks; a mark past the file's end is left out. */
export function marksByLine(marks: LineMark[], lines: number): Map<number, LineMark[]> {
  const byLine = new Map<number, LineMark[]>();
  for (const mark of marks) {
    if (mark.line < 1 || mark.line > lines) continue;
    byLine.set(mark.line, [...(byLine.get(mark.line) ?? []), mark]);
  }
  return byLine;
}

export function notesDom(marks: LineMark[]): HTMLElement {
  const box = document.createElement("div");
  box.className = "aa-cm-notes tw:flex tw:flex-col tw:gap-1 tw:pt-1 tw:pr-4 tw:pb-1.5 tw:pl-1";
  for (const mark of marks) {
    const note = document.createElement("div");
    note.className = `${CM_NOTE} aa-cm-note-${mark.kind}`;
    const dot = document.createElement("span");
    dot.className = CM_DOT;
    dot.setAttribute("aria-hidden", "true");
    const label = document.createElement("strong");
    label.textContent = `${mark.label}. `;
    const detail = document.createElement("span");
    detail.textContent = mark.detail;
    note.append(dot, label, detail);
    box.append(note);
  }
  return box;
}
