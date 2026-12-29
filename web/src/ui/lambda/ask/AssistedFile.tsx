/**
 * A file in the full-window editor with the agent in it: the path to where the cursor is above the code, and in the
 * code the toolbar under a selection, the chat when it's written there (CodeNotes.tsx), the lines that failed, where
 * there are answers, and a suggested change. The editor places those parts (code/monaco/parts.ts); they're drawn here, into elements of
 * this component's.
 */

import { ChevronRight } from "lucide-preact";
import { createPortal } from "preact/compat";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { CodeChange } from "../../../api/agent";
import type { LinePill } from "../../../code/assist";
import type { Viewer, ViewerLook } from "../../../code/editor";
import type { PathStep } from "../../../code/outline";
import type { FailingLine } from "../../../lib/codeAsk";
import {
  answerAbout,
  answeredIn,
  type CodeLines,
  changeFits,
  changeRows,
  isSameLines,
  type LineRange,
} from "../../../lib/codeAsk";
import type { Piece } from "../../../lib/codeTree";
import { Icon } from "../../Icon";
import type { Cursor } from "../CodeParts";
import { CodeView } from "../CodeView";
import { ChangeBar } from "./ChangeBar";
import { HOST_CLASS, useCodeNotes, useHost } from "./CodeNotes";
import { AskBar } from "./parts";
import type { CodeAsk } from "./useCodeAsk";

const PATH = [
  "aa-code-path tw:flex tw:items-center tw:gap-1 tw:h-7 tw:px-3.5 tw:border-b tw:border-line tw:overflow-hidden",
  "tw:whitespace-nowrap tw:text-muted tw:[font:.76rem_var(--mono)] tw:[&_button]:p-0 tw:[&_button]:border-0",
  "tw:[&_button]:[background:none] tw:[&_button]:text-muted tw:[&_button]:[font:inherit]",
  "tw:[&_button]:cursor-pointer tw:[&_button:hover]:text-accent-deep tw:[&_button:last-child]:text-ink",
].join(" ");
const WHY_FAILS = "Why does this fail?";
export const BAR_HOST = "aa-cm-bar-part";

/** The file's name, then what the line shown is inside, each a click to its line. */
function PathBar({ file, steps, onLine }: { file: string; steps: PathStep[]; onLine: (line: number) => void }) {
  return (
    <nav class={PATH} aria-label="Where this line is">
      <button type="button" onClick={() => onLine(1)}>
        {file}
      </button>
      {steps.map((step) => (
        <>
          <Icon key={`${step.line}-to`} of={ChevronRight} size={12} />
          <button key={step.line} type="button" onClick={() => onLine(step.line)}>
            {step.label}
          </button>
        </>
      ))}
    </nav>
  );
}

/** The lines a change puts in, in the file's own colours, once its language's parser is loaded. */
function useNewLines(change: CodeChange | null, language: string): { after: number; lines: Piece[][] }[] {
  const [drawn, setDrawn] = useState<{ after: number; lines: Piece[][] }[]>([]);
  useEffect(() => {
    let isCurrent = true;
    setDrawn([]);
    if (!change) return;
    import("../../../code/highlight").then(async ({ highlightLines, loadParser }) => {
      const parser = await loadParser(language);
      if (!isCurrent) return;
      const added = changeRows(change).added;
      setDrawn(added.map(({ after, lines }) => ({ after, lines: highlightLines(lines.join("\n"), parser) })));
    });
    return () => {
      isCurrent = false;
    };
  }, [change, language]);
  return drawn;
}

interface AssistedFileProps {
  name: string;
  file: string;
  /** Whether it's the editor's main file, not the one beside it. */
  isMain: boolean;
  look: ViewerLook;
  ask: CodeAsk;
  failing: FailingLine[];
  onLine: (line: number) => void;
  onName: (name: string) => void;
  onCursor: (cursor: Cursor) => void;
  onViewer: (viewer: Viewer | null) => void;
  onGo: (lines: CodeLines) => void;
  onUnselect: () => void;
}

export function AssistedFile({
  name,
  file,
  isMain,
  look,
  ask,
  failing,
  onLine,
  onName,
  onCursor,
  onViewer,
  onGo,
  onUnselect,
}: AssistedFileProps) {
  const [viewer, setViewer] = useState<Viewer | null>(null);
  const [steps, setSteps] = useState<PathStep[]>([]);
  const at = useRef(1);
  const barHost = useHost(BAR_HOST);
  const changeHost = useHost(`${HOST_CLASS} aa-cm-change-part`);
  const isHere = (lines: CodeLines | null) => (lines?.file === file ? lines : null);
  const selected = isHere(ask.selected);
  const cited = isHere(ask.cited ?? ask.lit);
  const change = ask.change?.file === file ? ask.change : null;
  const fits = change !== null && changeFits(change, look.text);
  const added = useNewLines(fits ? change : null, look.language);
  const answered = useMemo(
    () => answeredIn(ask.conversation.turns, file).filter((each) => each.last <= look.text.split("\n").length),
    [ask.conversation.turns, file, look.text],
  );
  const rows = useMemo(() => (fits && change ? changeRows(change) : null), [fits, change]);
  const changeEnd = change ? (rows?.end ?? 1) : null;
  const notes = useCodeNotes({ ask, name, file, source: look.text, viewer, isMain, changeEnd, onGo, onUnselect });
  const shownHere = ask.isOpen ? (notes.anchor ?? isHere(ask.shownLines)) : null;
  const hasBar = selected !== null && !isSameLines(selected, shownHere);
  const pills = useMemo<LinePill[]>(
    () => [
      ...failing.map((each) => ({ line: each.line, text: each.label, kind: "failing" as const })),
      ...answered
        .filter((each) => !shownHere || each.last !== shownHere.last)
        .map(({ last, count }) => ({
          line: last,
          text: `${count} answer${count === 1 ? "" : "s"} here`,
          kind: "answered" as const,
        })),
    ],
    [failing, answered, shownHere?.last],
  );

  useEffect(() => {
    if (!viewer) return;
    const changed = changeEnd === null ? [] : [{ line: changeEnd, host: changeHost }];
    viewer.assist({
      picked: selected ?? shownHere,
      cited: cited ?? notes.lit,
      pills,
      removed: rows?.removed ?? [],
      added,
      under: [...notes.above, ...changed, ...notes.below],
      bar: hasBar && selected ? { line: selected.last, host: barHost } : null,
    });
  }, [
    viewer,
    look.text,
    selected,
    shownHere,
    cited,
    notes.above,
    notes.below,
    notes.lit,
    pills,
    rows,
    added,
    change,
    hasBar,
  ]);
  useEffect(() => {
    if (viewer && change) viewer.reveal(change.start);
  }, [viewer, change]);

  const onPill = (pill: LinePill) => {
    if (pill.kind === "failing") {
      ask.ask(WHY_FAILS, { file, first: pill.line, last: pill.line });
      return;
    }
    const lines = answered.findLast((each) => each.last === pill.line);
    const turn = lines && answerAbout(ask.conversation.turns, lines);
    if (turn) ask.show(turn);
  };
  const onSelect = (range: LineRange | null) => ask.select(range ? { file, ...range } : null);
  const latest = useRef({ onPill, onSelect });
  latest.current = { onPill, onSelect };
  const assist = useMemo(
    () => ({
      isEditor: true,
      onPill: (pill: LinePill) => latest.current.onPill(pill),
      onSelect: (range: LineRange | null) => latest.current.onSelect(range),
    }),
    [],
  );

  return (
    <div class="aa-code-assisted tw:grid tw:grid-cols-[minmax(0,1fr)] tw:grid-rows-[auto_minmax(0,1fr)] tw:min-h-0">
      <PathBar file={file} steps={steps} onLine={(line) => viewer?.reveal(line)} />
      <CodeView
        look={look}
        assist={assist}
        onLine={onLine}
        onName={onName}
        onCursor={(line, column) => {
          at.current = line;
          setSteps(viewer?.path(line) ?? []);
          onCursor({ line, column });
        }}
        onViewer={(made) => {
          setViewer(made);
          setSteps(made?.path(at.current) ?? []);
          onViewer(made);
        }}
      />
      {hasBar && selected
        ? createPortal(
            <AskBar
              disabled={Boolean(ask.conversation.asking)}
              onOpen={() => ask.open(selected)}
              onAsk={(question) => ask.ask(question, selected)}
            />,
            barHost,
          )
        : null}
      {notes.parts}
      {change
        ? createPortal(<ChangeBar change={change} fits={fits} onHide={() => ask.showChange(null)} />, changeHost)
        : null}
    </div>
  );
}
