/**
 * A box to write JSON in, coloured as it's typed (code/jsonInput.ts, loaded with import()): a Lambda event, an
 * execution's input. Until the editor is in it's a plain text box holding the same text, which can be typed in too.
 */

import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import type { JsonInput, JsonInputHandlers } from "../code/jsonInput";

const BOX = [
  "aa-json-editor tw:block tw:w-full tw:h-[240px] tw:min-h-[120px] tw:max-h-[70vh] tw:resize-y tw:box-border",
  "tw:overflow-hidden tw:border tw:border-line-2 tw:rounded-lg tw:bg-paper",
  "tw:focus-within:border-accent tw:[&.aa-bad]:border-bad",
  "tw:[&.aa-json-dropping]:border-accent tw:[&.aa-json-dropping]:border-dashed tw:[&.aa-json-dropping]:bg-surface",
].join(" ");
const PLAIN = [
  "tw:block tw:w-full tw:h-full tw:box-border tw:resize-none tw:py-2.5 tw:px-3 tw:border-0 tw:bg-transparent",
  "tw:text-ink tw:[font:.82rem/1.55_var(--mono)] tw:focus:outline-none",
].join(" ");

interface JsonEditorProps extends JsonInputHandlers {
  value: string;
  label: string;
  isBad: boolean;
  /** A name of its own for the box, beside `aa-json-editor`. */
  hook: string;
  /** Takes a file dropped on the box; without it, a drop does what the browser does. */
  onFile?: (file: File | undefined) => void;
}

function hasFiles(event: DragEvent): boolean {
  return Array.from(event.dataTransfer?.types ?? []).includes("Files");
}

/** Makes the coloured editor in `host` and keeps it holding `value`; whether it's in yet. */
function useJsonInput({ value, label, onChange, onSubmit }: JsonEditorProps) {
  const host = useRef<HTMLDivElement>(null);
  const plain = useRef<HTMLTextAreaElement>(null);
  const input = useRef<JsonInput | null>(null);
  const latest = useRef({ value, onChange, onSubmit });
  latest.current = { value, onChange, onSubmit };
  const [isReady, setReady] = useState(false);

  useEffect(() => {
    let isCurrent = true;
    import("../code/jsonInput")
      .then(({ createJsonInput }) => {
        if (!isCurrent || !host.current) return;
        const wasTyping = document.activeElement === plain.current;
        input.current = createJsonInput(host.current, latest.current.value, label, {
          onChange: (text) => latest.current.onChange(text),
          onSubmit: () => latest.current.onSubmit(),
        });
        if (wasTyping) input.current.focus();
        setReady(true);
      })
      .catch(() => undefined);
    return () => {
      isCurrent = false;
      input.current?.destroy();
      input.current = null;
    };
  }, []);

  useLayoutEffect(() => input.current?.setText(value), [value]);
  return { host, plain, isReady };
}

/** `value` to edit, telling `onChange` each change and `onSubmit` Ctrl or Cmd Enter. */
export function JsonEditor(props: JsonEditorProps) {
  const { value, label, isBad, hook, onChange, onSubmit, onFile } = props;
  const { host, plain, isReady } = useJsonInput(props);
  const [isDropping, setDropping] = useState(false);
  const takeFile = (event: DragEvent) => {
    if (!onFile || !hasFiles(event)) return;
    event.preventDefault();
    event.stopPropagation();
    setDropping(event.type === "dragover");
    if (event.type === "drop") onFile(event.dataTransfer?.files[0]);
  };
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: a file can also be picked with a button
    <div
      class={`${BOX} ${hook}${isBad ? " aa-bad" : ""}${isDropping ? " aa-json-dropping" : ""}`}
      onDragOverCapture={takeFile}
      onDragLeave={() => setDropping(false)}
      onDropCapture={takeFile}
    >
      {isReady ? null : (
        <textarea
          ref={plain}
          class={PLAIN}
          spellcheck={false}
          aria-label={label}
          value={value}
          onInput={(event) => onChange(event.currentTarget.value)}
          onKeyDown={(event) => {
            if ((event.ctrlKey || event.metaKey) && event.key === "Enter") onSubmit();
          }}
        />
      )}
      <div class="tw:h-full" ref={host} />
    </div>
  );
}
