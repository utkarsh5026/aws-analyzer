/**
 * A file shown read-only in an editor loaded with import() the first time one is: CodeMirror (code/editor.ts), or
 * Monaco (code/monaco/) in the full-window editor. The file's text is plain lines until it's in, then the editor, kept
 * and told each new look rather than made again, so moving to another line or file keeps the reader's place in the page.
 * The handlers are read through a ref, so a new function each render doesn't rebuild anything. `assist` lets the agent be asked about what's selected
 * (code/assist.ts). It's drawn in the reader's theme and size (EditorTheme).
 */

import { useEffect, useRef, useState } from "preact/hooks";
import type { Viewer, ViewerHandlers, ViewerLook } from "../../code/editor";
import { codeLook } from "../../state";
import { themed } from "./EditorTheme";

const CM_PLAIN = [
  "aa-cm-plain tw:m-0 tw:h-full tw:overflow-auto tw:pt-1.5 tw:pr-3 tw:pb-1.5 tw:pl-14",
  "tw:[font:var(--aa-code-size,.8rem)/1.6_var(--mono)] tw:text-ink",
].join(" ");

type MakeViewer = (parent: HTMLElement, look: ViewerLook, handlers: ViewerHandlers) => Promise<Viewer>;

/** Monaco, a megabyte, only for the full-window editor; CodeMirror everywhere else. */
function loadViewer(isEditor: boolean): Promise<MakeViewer> {
  if (isEditor) return import("../../code/monaco/viewer").then((loaded) => loaded.createMonacoViewer);
  return import("../../code/editor").then((loaded) => loaded.createViewer);
}

interface CodeViewProps extends ViewerHandlers {
  /** Read once, when the viewer is made: it keeps the handlers it's given then. */
  assist?: ViewerHandlers["assist"];
  look: ViewerLook;
  onViewer?: ((viewer: Viewer | null) => void) | undefined;
}

/** `look.text` in the editor, with `look`'s line, marks and search shown, telling the handlers what the reader does. */
export function CodeView({ look, onLine, onName, onCursor, onLineAsked, onViewer, assist }: CodeViewProps) {
  const box = useRef<HTMLDivElement>(null);
  const viewer = useRef<Viewer | null>(null);
  const handlers = useRef<Omit<CodeViewProps, "look" | "assist">>({ onLine, onName, onCursor });
  handlers.current = { onLine, onName, onCursor, onViewer, ...(onLineAsked ? { onLineAsked } : {}) };
  const latestLook = useRef(look);
  latestLook.current = look;
  const [isReady, setReady] = useState(false);

  useEffect(() => {
    let isCurrent = true;
    loadViewer(assist?.isEditor ?? false).then(async (createViewer) => {
      const parent = box.current;
      if (!isCurrent || !parent) return;
      const made = await createViewer(parent, latestLook.current, {
        onLine: (line) => handlers.current.onLine(line),
        onName: (name) => handlers.current.onName(name),
        onCursor: (line, column) => handlers.current.onCursor(line, column),
        onLineAsked: (line) => handlers.current.onLineAsked?.(line) ?? false,
        assist,
      });
      if (!isCurrent) {
        made.destroy();
        return;
      }
      viewer.current = made;
      setReady(true);
      handlers.current.onViewer?.(made);
    });
    return () => {
      isCurrent = false;
      viewer.current?.destroy();
      viewer.current = null;
      handlers.current.onViewer?.(null);
    };
  }, []);

  useEffect(() => {
    const shown = viewer.current;
    if (!shown) return;
    shown.show(look).then(() => handlers.current.onViewer?.(shown));
  }, [
    look.text,
    look.language,
    look.label,
    look.line,
    look.needle,
    look.marks,
    look.wrap,
    look.map,
    look.place,
    isReady,
  ]);

  const { size } = codeLook.value;
  useEffect(() => viewer.current?.measure(), [size]);

  return (
    <div class="aa-cm-box tw:h-full tw:bg-surface tw:text-ink" {...themed()}>
      {isReady ? null : <pre class={CM_PLAIN}>{look.text}</pre>}
      <div class="aa-cm-host tw:h-full" ref={box} />
    </div>
  );
}
