/**
 * The toolbar under a selection where there's no room for an answer, the Code tab's own viewer: a question asked there
 * opens the full-window editor, which asks it about the same lines.
 */

import type { ComponentChildren } from "preact";
import { createPortal } from "preact/compat";
import { useEffect, useMemo, useState } from "preact/hooks";
import type { AssistHandlers, AssistLook } from "../../../code/assist";
import type { Viewer } from "../../../code/editor";
import type { CodeLines, LineRange } from "../../../lib/codeAsk";
import { BAR_HOST } from "./AssistedFile";
import { useHost } from "./CodeNotes";
import { AskBar } from "./parts";
import { askWhenOpened } from "./useCodeAsk";

const NOTHING: AssistLook = { picked: null, cited: null, pills: [], removed: [], added: [], under: [], bar: null };

interface SelectionAsk {
  /** What the viewer is made with, for it to tell of a selection. */
  assist: AssistHandlers;
  /** The toolbar, to draw beside the viewer. */
  toolbar: ComponentChildren;
}

export function useSelectionAsk(viewer: Viewer | null, file: string, openEditor: () => void): SelectionAsk {
  const [selected, setSelected] = useState<CodeLines | null>(null);
  const [range, setRange] = useState<LineRange | null>(null);
  const host = useHost(BAR_HOST);
  const assist = useMemo(() => ({ isEditor: false, onSelect: setRange, onPill: () => undefined }), []);
  useEffect(() => setSelected(range ? { file, ...range } : null), [range]);
  useEffect(() => setSelected(null), [file]);
  useEffect(() => {
    viewer?.assist({ ...NOTHING, picked: selected, bar: selected ? { line: selected.last, host } : null });
  }, [viewer, selected]);

  const askInEditor = (question: string) => {
    if (!selected) return;
    askWhenOpened(selected, question);
    viewer?.unselect();
    openEditor();
  };
  const bar = <AskBar hasKey={false} onOpen={() => askInEditor("")} onAsk={askInEditor} />;
  return { assist, toolbar: selected ? createPortal(bar, host) : null };
}
