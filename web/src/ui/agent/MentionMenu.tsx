/**
 * The question box's list of files for an @ being typed (lib/mentions.ts): useMentions works out what it holds and
 * hears its keys (↑ ↓ move, Enter or Tab picks, Esc closes), and MentionMenu draws it. It opens over the box, or under
 * it when there's no room above in what scrolls (the card in the code editor, near a file's first lines).
 */

import { FileText } from "lucide-preact";
import type { RefObject } from "preact";
import { useLayoutEffect, useRef, useState } from "preact/hooks";
import type { PageFile } from "../../api/code";
import { isSendKey } from "../../lib/chat";
import { findFiles } from "../../lib/codeEditor";
import { mentionAt, withMention } from "../../lib/mentions";
import { Icon } from "../Icon";
import { QUIET } from "../look";

export const MENTION_MENU_ID = "aa-ag-files";
const MOST_LISTED = 8;
const TALLEST = 248;
const SCROLLER = ".cm-scroller";
const MENU = [
  "aa-ag-files tw:absolute tw:left-0 tw:right-0 tw:z-10 tw:m-0 tw:p-1.5 tw:list-none tw:max-h-[240px]",
  "tw:overflow-y-auto tw:border tw:border-line-2 tw:rounded-xl tw:bg-surface tw:bottom-[calc(100%_+_8px)]",
  "tw:[box-shadow:0_18px_40px_-18px_rgba(43,38,34,.4)] tw:[&.aa-below]:bottom-auto",
  "tw:[&.aa-below]:top-[calc(100%_+_8px)]",
].join(" ");
const OPTION = [
  "tw:flex tw:items-center tw:gap-2 tw:py-1.5 tw:px-2.5 tw:rounded-lg tw:cursor-pointer tw:text-[.85rem]",
  "tw:[&[aria-selected='true']]:bg-accent-soft",
].join(" ");

export interface Mentions {
  files: PageFile[];
  picked: number;
  pick: (file: PageFile) => void;
  /** Hears a key first: true when the list took it. */
  onKey: (event: KeyboardEvent) => boolean;
  /** Follows the cursor, as it's typed at or moved. */
  onCaret: () => void;
  close: () => void;
}

/** The files for the @ at the cursor of `area`, whose text is `text`; none while nothing is being named. */
export function useMentions(
  area: RefObject<HTMLTextAreaElement | null>,
  text: string,
  setText: (text: string) => void,
  choices: PageFile[],
): Mentions {
  const [caret, setCaret] = useState(0);
  const [picked, setPicked] = useState(0);
  const [isShut, setShut] = useState(true);
  const landing = useRef<number | null>(null);
  const typed = isShut || !choices.length ? null : mentionAt(text, caret);
  const files = typed ? findFiles(choices, typed.query, MOST_LISTED) : [];

  useLayoutEffect(() => {
    if (landing.current === null) return;
    area.current?.setSelectionRange(landing.current, landing.current);
    landing.current = null;
  }, [text]);

  const pick = (file: PageFile) => {
    if (!typed) return;
    const named = withMention(text, typed, file.path);
    landing.current = named.caret;
    setText(named.text);
    setCaret(named.caret);
    setShut(true);
    area.current?.focus();
  };
  const onKey = (event: KeyboardEvent): boolean => {
    if (!files.length) return false;
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step) {
      setPicked((now) => (now + step + files.length) % files.length);
      return true;
    }
    if (event.key === "Escape") {
      setShut(true);
      return true;
    }
    const chosen = files[picked];
    const isNamedWhole = typed?.query === chosen?.path;
    if (!chosen || !(event.key === "Tab" || (isSendKey(event) && !isNamedWhole))) return false;
    pick(chosen);
    return true;
  };
  return {
    files,
    picked,
    pick,
    onKey,
    onCaret: () => {
      setCaret(area.current?.selectionStart ?? 0);
      setPicked(0);
      setShut(false);
    },
    close: () => setShut(true),
  };
}

function hasRoomAbove(menu: HTMLElement): boolean {
  const box = menu.parentElement?.getBoundingClientRect().top ?? 0;
  const top = menu.closest(SCROLLER)?.getBoundingClientRect().top ?? 0;
  return box - top >= TALLEST;
}

export function MentionMenu({ mentions }: { mentions: Mentions }) {
  const list = useRef<HTMLUListElement>(null);
  const [isBelow, setBelow] = useState(false);
  useLayoutEffect(() => {
    if (list.current) setBelow(!hasRoomAbove(list.current));
  }, []);
  return (
    <ul
      ref={list}
      class={`${MENU}${isBelow ? " aa-below" : ""}`}
      id={MENTION_MENU_ID}
      // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: the box's list of files
      role="listbox"
      aria-label="The function's files"
    >
      {mentions.files.map((file, index) => {
        const name = file.path.split("/").pop() ?? file.path;
        return (
          // biome-ignore lint/a11y/useFocusableInteractive: focus stays in the box (aria-activedescendant)
          <li
            key={file.path}
            id={`${MENTION_MENU_ID}-${index}`}
            class={OPTION}
            // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: an option of the files' listbox
            role="option"
            aria-selected={index === mentions.picked}
            onMouseDown={(event) => {
              event.preventDefault();
              mentions.pick(file);
            }}
          >
            <Icon of={FileText} />
            <span class="tw:font-mono tw:text-ink">{name}</span>
            <span class={`${QUIET} tw:min-w-0 tw:truncate`}>{file.path === name ? "" : file.path}</span>
            {file.kind === "library" ? <span class={`${QUIET} tw:ml-auto`}>library</span> : null}
          </li>
        );
      })}
    </ul>
  );
}
