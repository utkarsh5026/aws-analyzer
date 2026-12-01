/**
 * What the Code tab and its full-window editor both draw around a file: whether long lines wrap (kept for the next
 * visit in localStorage), the status line (language, where the cursor is, how many lines, read-only, what the marks
 * mean), and the list of the lines worth a look in the file shown, each moving the editor to its line.
 */

import { useState } from "preact/hooks";
import type { LineMark } from "../../api/code";
import { markCounts } from "../../lib/codeEditor";

const WRAP_KEY = "aa-code-wrap";
const WRAP_ON = "1";

const LANGUAGE_NAMES: Record<string, string> = {
  python: "Python",
  javascript: "JavaScript",
  jsx: "JavaScript (JSX)",
  typescript: "TypeScript",
  tsx: "TypeScript (TSX)",
  json: "JSON",
  yaml: "YAML",
};

const KIND_WORDS: Record<LineMark["kind"], string> = { aws: "AWS call", warn: "Worth fixing", info: "Worth knowing" };

function storedWrap(): boolean {
  try {
    return localStorage.getItem(WRAP_KEY) === WRAP_ON;
  } catch {
    return false;
  }
}

function storeWrap(isOn: boolean): void {
  try {
    localStorage.setItem(WRAP_KEY, isOn ? WRAP_ON : "");
  } catch {
    return;
  }
}

/** Whether long lines wrap, and a function that flips it; kept in localStorage when the browser allows it. */
export function useWrap(): [boolean, () => void] {
  const [isOn, setOn] = useState(storedWrap);
  const flip = () => {
    storeWrap(!isOn);
    setOn(!isOn);
  };
  return [isOn, flip];
}

/** Where the editor's cursor is, from 1. */
export interface Cursor {
  line: number;
  column: number;
}

/** A language as people say it: 'python' -> 'Python', '' -> 'Plain text'. */
export function languageName(language: string): string {
  return LANGUAGE_NAMES[language] ?? "Plain text";
}

function marksSummary(marks: LineMark[]): string {
  const counts = markCounts(marks);
  const parts = [];
  if (counts.aws) parts.push(`${counts.aws} AWS call${counts.aws === 1 ? "" : "s"}`);
  const toLook = counts.warn + counts.info;
  if (toLook) parts.push(`${toLook} line${toLook === 1 ? "" : "s"} worth a look`);
  return parts.join(" · ");
}

interface StatusProps {
  language: string;
  cursor: Cursor;
  lines: number;
  marks: LineMark[];
  more?: string;
}

/** The line under a file: its language, the cursor, its length, that it's read-only, and its marks counted. */
export function StatusLine({ language, cursor, lines, marks, more }: StatusProps) {
  const summary = marksSummary(marks);
  return (
    <p class="aa-cm-status">
      <span>{languageName(language)}</span>
      <span>{`Ln ${cursor.line}, Col ${cursor.column}`}</span>
      <span>{`${lines.toLocaleString("en-US")} line${lines === 1 ? "" : "s"}`}</span>
      <span>Read-only</span>
      {summary ? <span class="aa-cm-status-marks">{summary}</span> : null}
      {more ? <span class="aa-cm-status-more">{more}</span> : null}
    </p>
  );
}

/** The lines worth a look in the file shown, each a button that moves the editor to it. */
export function MarkList({ marks, onLine }: { marks: LineMark[]; onLine: (line: number) => void }) {
  if (!marks.length) return <p class="aa-quiet">Nothing marked in this file: no AWS calls or findings on its lines.</p>;
  return (
    <ul class="aa-cm-marklist" aria-label="Lines worth a look">
      {marks.map((mark) => (
        <li key={`${mark.line}:${mark.kind}:${mark.label}`}>
          <button type="button" onClick={() => onLine(mark.line)} title={mark.detail}>
            <span class={`aa-cm-gutter-mark aa-cm-mark-${mark.kind}`} aria-hidden="true" />
            <span class="aa-cm-marklabel">{mark.label}</span>
            <span class="aa-quiet">{`${KIND_WORDS[mark.kind]} · line ${mark.line}`}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
