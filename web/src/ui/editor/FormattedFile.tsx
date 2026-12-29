/**
 * A JSON file laid out to be read (lib/formatJson.ts), in place of the file as it is: the Format button's state, which is
 * one for every file and kept, and the file drawn. Its lines aren't the file's, so a line clicked is only lit here and
 * never goes in the address, and the agent isn't asked about it: the chat shows the file as it is.
 */

import { Braces } from "lucide-preact";
import { useEffect, useMemo, useState } from "preact/hooks";
import { VscJson } from "react-icons/vsc";
import type { Viewer, ViewerLook } from "../../code/editor";
import type { LineLink } from "../../lib/editorThings";
import { type Formatted, formattedFile, formattedLine, isJsonFile } from "../../lib/formatJson";
import { codeLook, setCodeLook } from "../../state";
import { Icon } from "../Icon";
import type { Cursor } from "../lambda/CodeParts";
import { Codicon } from "./codicons";
import { PlainFile } from "./PlainFile";

const NOT_WHILE_ASKING = "While you ask about it, it's shown as it is";
const NO_MARKS: ViewerLook["marks"] = [];
const NO_LINKS: LineLink[] = [];
const FORMAT = "Lay the JSON out, a value to a line. The file isn't changed";

/** What Format does to a file. */
export interface Formatting {
  /** Whether it's a JSON file, which has the button. */
  isOffered: boolean;
  /** Why it can't be laid out, '' when it can. */
  whyNot: string;
  /** The file laid out, null while it's shown as it is. */
  shown: Formatted | null;
}

/** How `file` is shown; `isAsked` is whether the agent is open on it. */
export function useFormatting(file: string, source: string | null, isAsked = false): Formatting {
  const isOffered = source !== null && isJsonFile(file);
  const formatted = useMemo(() => (isOffered && source !== null ? formattedFile(source) : ""), [isOffered, source]);
  if (typeof formatted === "string") return { isOffered, whyNot: formatted, shown: null };
  if (isAsked) return { isOffered, whyNot: NOT_WHILE_ASKING, shown: null };
  return { isOffered, whyNot: "", shown: codeLook.value.isFormatted ? formatted : null };
}

export function flipFormatted(): void {
  setCodeLook({ isFormatted: !codeLook.value.isFormatted });
}

interface FormatButtonProps {
  formatting: Formatting;
  class: string;
  iconOnly?: boolean;
}

/** Lays the file out or puts it back; nothing for a file that isn't JSON. */
export function FormatButton({ formatting, class: look, iconOnly = false }: FormatButtonProps) {
  const { isOffered, whyNot, shown } = formatting;
  if (!isOffered) return null;
  return (
    <button
      type="button"
      class={`${look} tw:disabled:opacity-40 tw:disabled:cursor-default`}
      aria-label="Format"
      title={whyNot || FORMAT}
      aria-pressed={shown !== null}
      disabled={whyNot !== ""}
      onClick={flipFormatted}
    >
      {iconOnly ? <Codicon of={VscJson} /> : <Icon of={Braces} />}
      {iconOnly ? null : "Format"}
    </button>
  );
}

interface FormattedFileProps {
  formatted: Formatted;
  /** What the file as it is would be drawn with. */
  look: ViewerLook;
  /** Whether it's in the full-window editor. */
  isEditor?: boolean;
  onCursor: (cursor: Cursor) => void;
  onViewer: (viewer: Viewer | null) => void;
}

/** The file laid out, open on the line `look.line` of the file became. */
export function FormattedFile({ formatted, look, isEditor = true, onCursor, onViewer }: FormattedFileProps) {
  const [picked, setPicked] = useState(0);
  useEffect(() => setPicked(0), [look.line, formatted]);
  const laidOut = {
    ...look,
    text: formatted.text,
    language: "json",
    line: picked || formattedLine(formatted, look.line),
    marks: NO_MARKS,
    place: look.place ? `${look.place} formatted` : "",
  };
  return (
    <PlainFile
      look={laidOut}
      links={NO_LINKS}
      isEditor={isEditor}
      onLine={setPicked}
      onOpen={() => undefined}
      onCursor={onCursor}
      onViewer={onViewer}
    />
  );
}
