/**
 * A file in the code editor that the agent isn't asked about: a state machine's definition or an S3 file, with the
 * editor's folding and Find. A line that runs a Lambda function says so at its end, and that, or Ctrl and a
 * click on the line, opens the function's code.
 */

import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { type LinePill, NO_ASSIST } from "../../code/assist";
import type { Viewer, ViewerLook } from "../../code/editor";
import type { PathStep } from "../../code/outline";
import type { LineLink } from "../../lib/editorThings";
import type { Cursor } from "../lambda/CodeParts";
import { CodeView } from "../lambda/CodeView";
import { Breadcrumbs } from "./Breadcrumbs";

const NO_STEPS: PathStep[] = [];

interface PlainFileProps {
  look: ViewerLook;
  links: LineLink[];
  /** Whether it's in the full-window editor, which is Monaco. */
  isEditor?: boolean;
  onLine: (line: number) => void;
  onOpen: (of: string) => void;
  onCursor: (cursor: Cursor) => void;
  onViewer: (viewer: Viewer | null) => void;
}

export function PlainFile({ look, links, isEditor = true, onLine, onOpen, onCursor, onViewer }: PlainFileProps) {
  const [viewer, setViewer] = useState<Viewer | null>(null);
  const openLine = (line: number): boolean => {
    const link = links.find((each) => each.line === line);
    if (link) onOpen(link.of);
    return Boolean(link);
  };
  const latest = useRef(openLine);
  latest.current = openLine;
  const assist = useMemo(
    () => ({ isEditor, onSelect: () => undefined, onPill: ({ line }: LinePill) => void latest.current(line) }),
    [],
  );
  useEffect(() => {
    const pills = links.map(({ line, label }): LinePill => ({ line, text: label, kind: "opens" }));
    viewer?.assist({ ...NO_ASSIST, pills });
  }, [viewer, links, look.text]);
  const view = (
    <CodeView
      look={look}
      assist={assist}
      onLine={onLine}
      onName={() => undefined}
      onLineAsked={openLine}
      onCursor={(line, column) => onCursor({ line, column })}
      onViewer={(made) => {
        setViewer(made);
        onViewer(made);
      }}
    />
  );
  if (!isEditor) return view;
  return (
    <div class="tw:grid tw:grid-cols-[minmax(0,1fr)] tw:grid-rows-[auto_minmax(0,1fr)] tw:min-h-0">
      <Breadcrumbs file={look.label} steps={NO_STEPS} onLine={(line) => viewer?.reveal(line)} />
      {view}
    </div>
  );
}
