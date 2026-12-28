/**
 * What the code editor reads: the package of every function open in it with the lines worth marking in each, every state
 * machine's definition, and, for the file in front and the one beside it, their text and the lines that failed. A
 * package is downloaded once by the server, so another file of it reads nothing from AWS; a function's errors, and an
 * S3 file's text, are read only while they're shown.
 */

import { useMemo } from "preact/hooks";
import type { CodePage, LineMark, MarksPage } from "../../api/code";
import type { ErrorsPage } from "../../api/errors";
import type { DefinitionPage } from "../../api/stepfunctions";
import type { OutlineItem } from "../../code/outline";
import { marksIn } from "../../lib/codeEditor";
import { readTab } from "../../lib/codeWorkspace";
import {
  bucketPage,
  cutNote,
  definitionAddress,
  definitionLinks,
  isFunctionThing,
  type LineLink,
  machineCode,
  machineMarks,
  s3Page,
  thingKind,
  UNKNOWN_SIZE,
  uriOf,
} from "../../lib/editorThings";
import { humanSize } from "../../lib/progress";
import { s3Read, useS3Texts } from "../editor/useS3Texts";
import { useRead, useReads } from "../useRead";
import { codeAddress, errorsAddress, marksAddress } from "./codeLinks";

const PYTHON = "python";
const NO_MARKS: LineMark[] = [];
const NO_CAUSES: ErrorsPage["causes"] = [];
const NO_LINKS: LineLink[] = [];

export function isPythonPage(page: CodePage | null | undefined): boolean {
  return (page?.function.runtime ?? "").startsWith(PYTHON);
}

/** One thing open in the editor: its files, null while they're read, or why they couldn't be. */
export interface OpenFunction {
  of: string;
  page: CodePage | null;
  error: string;
  marks: LineMark[];
  /** A state machine's states, which its outline lists, and the functions its lines run. */
  outline?: OutlineItem[];
  links?: LineLink[];
}

/** A state machine open: its definition as a page, kept while the answer is the same one. */
function openMachine(of: string, definition: DefinitionPage): OpenFunction {
  return {
    of,
    page: machineCode(of, definition),
    error: "",
    marks: machineMarks(definition),
    outline: definition.states.map(({ name, line, depth }) => ({ name, line, depth, kind: "state" })),
    links: definitionLinks(definition),
  };
}

const drawnMachines = new WeakMap<DefinitionPage, OpenFunction>();

function machineOf(of: string, definition: DefinitionPage): OpenFunction {
  const drawn = drawnMachines.get(definition) ?? openMachine(of, definition);
  drawnMachines.set(definition, drawn);
  return drawn;
}

/** What's open, in order; the page's own function (`own`), when it has one, is already read. A bucket's files come with withBuckets. */
export function useOpenFunctions(things: string[], own: OpenFunction | null): OpenFunction[] {
  const others = things.filter((of) => of !== own?.of && isFunctionThing(of));
  const packages = useReads<CodePage>(others.map((of) => codeAddress(of, "")));
  const read = (of: string) => packages.get(codeAddress(of, ""));
  const marked = useReads<MarksPage>(others.filter((of) => isPythonPage(read(of)?.data)).map(marksAddress));
  const machines = things.filter((of) => thingKind(of) === "machine");
  const definitions = useReads<DefinitionPage>(machines.map(definitionAddress));
  return things.map((of) => {
    if (own && of === own.of) return own;
    if (thingKind(of) === "bucket") return { of, page: null, error: "", marks: NO_MARKS };
    if (thingKind(of) === "machine") {
      const { data, error = "" } = definitions.get(definitionAddress(of)) ?? {};
      return data ? machineOf(of, data) : { of, page: null, error, marks: NO_MARKS };
    }
    const { data = null, error = "" } = read(of) ?? {};
    return { of, page: data, error, marks: marked.get(marksAddress(of))?.data?.marks ?? NO_MARKS };
  });
}

/** What's open with each bucket's files: the ones with a tab, by lib/codeWorkspace.ts's keys. */
export function withBuckets(open: OpenFunction[], tabs: string[]): OpenFunction[] {
  const files = tabs.map(readTab);
  return open.map((each) => {
    if (thingKind(each.of) !== "bucket") return each;
    const mine = [...new Set(files.filter(({ of }) => of === each.of).map(({ file }) => file))];
    const sizeOf = (file: string) => s3Read(uriOf(each.of, file)).text?.size ?? UNKNOWN_SIZE;
    return { ...each, page: bucketPage(each.of, mine, sizeOf) };
  });
}

/** A file shown in the editor. */
export interface Pane {
  /** What it's of, '' for a pane that shows nothing. */
  of: string;
  file: string;
  page: CodePage | null;
  error: string;
  marks: LineMark[];
  causes: ErrorsPage["causes"];
  /** Why the lines that failed aren't marked, '' when they are. */
  causesError: string;
  /** That only its first part is shown, '' when it's whole. */
  cut: string;
  links: LineLink[];
  outline: OutlineItem[] | null;
}

function cutPackageNote(page: CodePage | null): string {
  return page?.truncated ? `Only the first ${humanSize(page.source_limit)} is shown.` : "";
}

/** An S3 file as a pane reads it; nothing for a file of anything else. */
function useS3Pane(of: string, file: string): { page: CodePage | null; error: string; cut: string } {
  const isS3 = thingKind(of) === "bucket" && file !== "";
  const uri = isS3 ? uriOf(of, file) : "";
  const { text, error } = useS3Texts(isS3 ? [uri] : [])(uri);
  const page = useMemo(() => (text ? s3Page(of, file, text) : null), [of, file, text]);
  return { page, error, cut: text ? cutNote(file, text) : "" };
}

/** The file `file` of `of` ('' for its first: a function's handler's), whose page is `given` when it's been read already. */
export function usePane(of: string, file: string, open: OpenFunction[], given: CodePage | null = null): Pane {
  const opened = open.find((each) => each.of === of);
  const isFunction = isFunctionThing(of);
  const isBucket = thingKind(of) === "bucket";
  const read = useRead<CodePage>(isFunction && file && !given ? codeAddress(of, file) : null);
  const errors = useRead<ErrorsPage>(isFunction ? errorsAddress(of) : null);
  const object = useS3Pane(of, file);
  const own = isFunction && file ? read.data : (opened?.page ?? null);
  const page = given ?? (isBucket ? object.page : own);
  const shown = page?.file ?? file;
  const every = opened?.marks ?? NO_MARKS;
  const marks = useMemo(() => marksIn(every, shown), [every, shown]);
  return {
    of,
    file: shown,
    page,
    error: read.error || object.error || (page ? "" : (opened?.error ?? "")),
    marks,
    causes: errors.data?.causes ?? NO_CAUSES,
    causesError: errors.error,
    cut: object.cut || cutPackageNote(page),
    links: opened?.links ?? NO_LINKS,
    outline: opened?.outline ?? null,
  };
}
