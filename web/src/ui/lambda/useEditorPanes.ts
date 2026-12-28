/**
 * What the full-window editor reads: the package of every function open in it with the lines worth marking in each,
 * and, for the file in front and the one beside it, their text and the lines that failed. A package is downloaded once
 * by the server, so another file of it reads nothing from AWS; a function's errors are read only while one of its files
 * is shown.
 */

import { useMemo } from "preact/hooks";
import type { CodePage, LineMark, MarksPage } from "../../api/code";
import type { ErrorsPage } from "../../api/errors";
import { marksIn } from "../../lib/codeEditor";
import { useRead, useReads } from "../useRead";
import { codeAddress, errorsAddress, marksAddress } from "./codeLinks";

const PYTHON = "python";
const NO_MARKS: LineMark[] = [];
const NO_CAUSES: ErrorsPage["causes"] = [];

export function isPythonPage(page: CodePage | null | undefined): boolean {
  return (page?.function.runtime ?? "").startsWith(PYTHON);
}

/** One function open in the editor: its package, null while it's read, or why it couldn't be. */
export interface OpenFunction {
  of: string;
  page: CodePage | null;
  error: string;
  marks: LineMark[];
}

/** The functions open, in order; the page's own (`own`), when it has one, is already read. */
export function useOpenFunctions(functions: string[], own: OpenFunction | null): OpenFunction[] {
  const others = functions.filter((of) => of !== own?.of);
  const packages = useReads<CodePage>(others.map((of) => codeAddress(of, "")));
  const read = (of: string) => packages.get(codeAddress(of, ""));
  const marked = useReads<MarksPage>(others.filter((of) => isPythonPage(read(of)?.data)).map(marksAddress));
  return functions.map((of) => {
    if (of === own?.of) return own;
    const { data = null, error = "" } = read(of) ?? {};
    return { of, page: data, error, marks: marked.get(marksAddress(of))?.data?.marks ?? NO_MARKS };
  });
}

/** A file shown in the editor. */
export interface Pane {
  /** Its function, '' for a pane that shows nothing. */
  of: string;
  file: string;
  page: CodePage | null;
  error: string;
  marks: LineMark[];
  causes: ErrorsPage["causes"];
  /** Why the lines that failed aren't marked, '' when they are. */
  causesError: string;
}

/** The file `file` of the function `of` ('' for its handler's), whose page is `given` when it's been read already. */
export function usePane(of: string, file: string, open: OpenFunction[], given: CodePage | null = null): Pane {
  const opened = open.find((each) => each.of === of);
  const read = useRead<CodePage>(of && file && !given ? codeAddress(of, file) : null);
  const errors = useRead<ErrorsPage>(of ? errorsAddress(of) : null);
  const page = given ?? (file ? read.data : (opened?.page ?? null));
  const shown = page?.file ?? file;
  const every = opened?.marks ?? NO_MARKS;
  const marks = useMemo(() => marksIn(every, shown), [every, shown]);
  return {
    of,
    file: shown,
    page,
    error: read.error || (page ? "" : (opened?.error ?? "")),
    marks,
    causes: errors.data?.causes ?? NO_CAUSES,
    causesError: errors.error,
  };
}
