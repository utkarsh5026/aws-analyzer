/**
 * A file in the code editor that the agent isn't asked about: a state machine's definition or an S3 file, with the
 * editor's folding and Find. A line that runs a Lambda function says so at its end, and that, or Ctrl and a
 * click on the line, opens the function's code.
 */

import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { type LinePill, NO_ASSIST } from "../../code/assist";
import type { Viewer, ViewerLook } from "../../code/editor";
import type { LineLink } from "../../lib/editorThings";
import type { Cursor } from "../lambda/CodeParts";
import { CodeView } from "../lambda/CodeView";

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
  return (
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
}
