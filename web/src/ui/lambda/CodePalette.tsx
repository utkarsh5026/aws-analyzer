/**
 * The editor's one box to type in (Ctrl P): a file of anything open by part of its name, 'parse.py:12' for a line of it
 * and ':40' for a line of the file shown; '>' for a command (Ctrl Shift P), a theme being shown while it's pointed at.
 * Opening something (Ctrl O, or '+' typed) is the same box: functions, state machines and S3 files (foundThings.tsx).
 * Enter opens one, Ctrl Enter opens it beside, and Shift Enter or a line's Add button adds it and leaves the box open for
 * the next. The arrow keys move and Esc closes.
 */

import { Check, CornerDownRight, FileText, Plus, Search } from "lucide-preact";
import { Fragment } from "preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { readGoTo } from "../../lib/codeEditor";
import { findEverywhere, functionLabel } from "../../lib/codeWorkspace";
import { EDITOR_THEMES } from "../../lib/editorTheme";
import { codeLook, setCodeLook, themePreview } from "../../state";
import {
  firstPicked,
  foundFunctions,
  foundMachines,
  foundThings,
  type ThingNames,
  useS3Listing,
  useThingNames,
  WANTED,
  type Wanted,
} from "../editor/foundThings";
import { LanguageIcon } from "../editor/LanguageIcon";
import type { EditorCommand, Found, Item, PaletteProps } from "../editor/paletteItems";
import { COMMAND_MARK, LINE_MARK, THING_MARK } from "../editor/paletteItems";
import { Icon } from "../Icon";
import { QUIET } from "../look";

const GOTO = [
  "aa-goto tw:absolute tw:top-1.5 tw:left-[50%] tw:z-50 tw:w-[min(600px,calc(100%_-_32px))]",
  "tw:[transform:translateX(-50%)] tw:border tw:border-line-2 tw:rounded-lg tw:bg-paper",
  "tw:[box-shadow:0_4px_18px_rgb(0_0_0_/_24%)] tw:overflow-hidden",
].join(" ");
const GOTO_BOX = [
  "aa-goto-box tw:flex tw:items-center tw:gap-1.5 tw:m-1.5 tw:h-[26px] tw:px-2 tw:border tw:border-accent",
  "tw:rounded-sm tw:bg-surface tw:text-muted tw:[&_input]:flex-1 tw:[&_input]:min-w-0 tw:[&_input]:border-0",
  "tw:[&_input]:[outline:none]! tw:[&_input]:[background:none] tw:[&_input]:text-ink",
  "tw:[&_input]:[font:13px_var(--sans)]",
].join(" ");
const GOTO_LIST = [
  "aa-goto-list tw:max-h-[50vh] tw:m-0 tw:px-1.5 tw:pb-1.5 tw:overflow-auto tw:list-none tw:[&_button]:flex",
  "tw:[&_button]:w-full tw:[&_button]:items-center tw:[&_button]:gap-1.5 tw:[&_button]:h-6",
  "tw:[&_button]:px-2 tw:[&_button]:border-0 tw:[&_button]:rounded-[3px] tw:[&_button]:[background:none]",
  "tw:[&_button]:text-ink tw:[&_button]:[font:13px_var(--sans)] tw:[&_button]:text-left",
  "tw:[&_button]:cursor-pointer tw:[&_li.aa-on_button]:bg-accent-soft",
  "tw:[&_button:hover]:bg-paper-2",
].join(" ");
const KINDS = [
  "aa-goto-kinds tw:m-0 tw:border-x-0 tw:border-t-0 tw:flex tw:gap-1.5 tw:py-2 tw:px-3 tw:border-b tw:border-b-line tw:[&_button]:py-[3px]",
  "tw:[&_button]:px-2.5 tw:[&_button]:border tw:[&_button]:border-line-2 tw:[&_button]:rounded-md",
  "tw:[&_button]:bg-surface tw:[&_button]:text-ink tw:[&_button]:[font:.78rem_var(--sans)]",
  "tw:[&_button]:cursor-pointer tw:[&_button[aria-pressed='true']]:bg-accent-soft",
  "tw:[&_button[aria-pressed='true']]:border-accent",
].join(" ");
const SECTION = "aa-goto-section tw:pt-2 tw:px-2.5 tw:pb-1 tw:text-muted tw:text-[.74rem]";
const LIST_NOTE = "aa-goto-listnote tw:py-1.5 tw:px-3.5 tw:text-muted tw:text-[.78rem]";
const DETAIL = `${QUIET} tw:min-w-0 tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap`;
const TAIL = `${QUIET} aa-goto-kind tw:ml-auto tw:flex-none`;

const ADD = [
  "aa-goto-add tw:[li_>_&]:absolute tw:[li_>_&]:right-1.5 tw:[li_>_&]:top-0.5 tw:[li_>_&]:w-auto tw:[li_>_&]:h-5",
  "tw:[li_>_&]:px-2 tw:[li_>_&]:gap-0 tw:[li_>_&]:border tw:[li_>_&]:border-line-2 tw:[li_>_&]:bg-surface",
  "tw:[li_>_&]:rounded-sm tw:[li_>_&]:[font:.76rem_var(--sans)] tw:[li_>_&:hover]:border-accent",
  "tw:opacity-0 tw:[li:hover_>_&]:opacity-100 tw:[li.aa-on_>_&]:opacity-100 tw:focus-visible:opacity-100",
].join(" ");
const ADDED = [
  "aa-goto-added tw:absolute tw:right-3.5 tw:top-0.5 tw:text-ok tw:[font:.76rem_var(--sans)] tw:pointer-events-none",
].join(" ");

const NOTE = "aa-goto-note tw:m-0 tw:py-2 tw:px-3.5 tw:border-t tw:border-t-line tw:text-ink tw:text-[.8rem]";

const FILE_KEYS = "Enter opens · Ctrl Enter opens beside · > for commands · Ctrl O opens something else";
const FILE_HINT = "Go to a file, or parse.py:12, or :40 for a line";
const THING_HINT = "A name, an ARN, a console link or an s3:// path";
const COMMAND_KEYS = "Enter runs · ↑ ↓ move · Esc closes";

function baseName(path: string): string {
  return path.split("/").pop() ?? path;
}

const MOST_OFFERED = 4;

/** The functions and state machines not open whose names hold what's typed, offered after the files. */
function offeredThings(props: PaletteProps, names: ThingNames, query: string): Item[] {
  if (!query) return [];
  return [...foundFunctions(props, names, query, MOST_OFFERED), ...foundMachines(props, names, query, MOST_OFFERED)]
    .filter(({ add }) => add)
    .map(({ section, ...item }) => item);
}

function foundFiles(props: PaletteProps, names: ThingNames, text: string): Found {
  const { open, shown, onOpen } = props;
  const { query, line } = readGoTo(text);
  if (text === LINE_MARK) return { items: [], none: "Type a line's number.", help: FILE_KEYS };
  if (!query && line) {
    const item = { key: "line", icon: CornerDownRight, label: `Line ${line} of the file shown` };
    return { items: [{ ...item, run: () => onOpen(shown, "", line, false) }], none: null, help: FILE_KEYS };
  }
  const packages = new Map(open.map(({ of, page }) => [of, page?.files ?? []]));
  const files = findEverywhere(packages, query, shown).map(({ of, path, kind }) => ({
    key: `${of}/${path}`,
    icon: FileText,
    file: path,
    label: baseName(path),
    detail: path.includes("/") ? path : "",
    tail: [kind === "library" ? "library" : "", open.length > 1 ? functionLabel(of) : ""].filter(Boolean).join(" · "),
    run: (isBeside: boolean) => onOpen(of, path, line, isBeside),
  }));
  const items = [...files, ...offeredThings(props, names, query)];
  return { items, none: "Nothing's name holds that. Ctrl O looks in S3 too.", help: FILE_KEYS };
}

function foundCommands(commands: EditorCommand[], text: string): Found {
  const themes: Item[] = EDITOR_THEMES.map(({ key, label }) => ({
    key: `theme-${key}`,
    label: `Color theme: ${label}`,
    tail: codeLook.value.theme === key ? "in use" : "",
    theme: key,
    run: () => setCodeLook({ theme: key }),
  }));
  const named = commands.map(({ label, keys = "", run }) => ({ key: label, label, tail: keys, run }));
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  const items = [...named, ...themes].filter(({ label }) => words.every((word) => label.toLowerCase().includes(word)));
  return { items, none: "No command is called that.", help: COMMAND_KEYS };
}

function useFound(props: PaletteProps, text: string, kind: Wanted): Found {
  const isThings = text.startsWith(THING_MARK);
  const isCommands = text.startsWith(COMMAND_MARK);
  const names = useThingNames(isThings || (!isCommands && text !== ""), isThings);
  const typed = isThings ? text.slice(1).trim() : "";
  const listed = useS3Listing(isThings ? typed : "");
  if (isThings) return foundThings(props, names, listed, typed, kind);
  if (isCommands) return foundCommands(props.commands, text.slice(1));
  return foundFiles(props, names, text);
}

/** Shows the theme pointed at, and the one in use again once nothing is. */
function usePreview(theme: string): void {
  useEffect(() => {
    themePreview.value = theme;
    return () => {
      themePreview.value = "";
    };
  }, [theme]);
}

function ItemLine({ item, isOn, onPick }: { item: Item; isOn: boolean; onPick: (isBeside: boolean) => void }) {
  const line = useRef<HTMLLIElement>(null);
  useLayoutEffect(() => {
    if (isOn) line.current?.scrollIntoView({ block: "nearest" });
  }, [isOn]);
  return (
    <li class={`tw:relative${isOn ? " aa-on" : ""}`} ref={line}>
      <button
        type="button"
        aria-current={isOn ? "true" : undefined}
        onClick={(event) => onPick(event.ctrlKey || event.metaKey)}
      >
        {item.service ? (
          <img src={`static/icons/${item.service}.svg`} alt="" width={16} height={16} />
        ) : item.file ? (
          <LanguageIcon path={item.file} />
        ) : item.icon ? (
          <Icon of={item.icon} />
        ) : null}
        <span class="aa-goto-name tw:flex-none">{item.label}</span>
        <span class={DETAIL}>{item.detail}</span>
        {item.tail ? <span class={TAIL}>{item.tail}</span> : null}
      </button>
      {item.add ? (
        <button
          type="button"
          class={ADD}
          aria-label={`Add ${item.label}`}
          title="Add it and go on (Shift Enter)"
          onClick={item.add}
        >
          <Icon of={Plus} size={13} />
          Add
        </button>
      ) : null}
      {item.add === null ? (
        <span class={ADDED}>
          <Icon of={Check} size={13} />
          Open
        </span>
      ) : null}
    </li>
  );
}

export function CodePalette(props: PaletteProps) {
  const { start, note, onClose } = props;
  const [text, setText] = useState(start);
  const [kind, setKind] = useState<Wanted>("all");
  const [moved, setActive] = useState<number | null>(null);
  const input = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => input.current?.focus(), []);
  const { items, none, help, note: listNote } = useFound(props, text, kind);
  const active = moved ?? firstPicked(items, text);
  const isThings = text.startsWith(THING_MARK);
  usePreview(items[active]?.theme ?? "");

  const type = (typed: string) => {
    setText(typed);
    setActive(null);
    input.current?.focus();
  };
  const pick = (item: Item, isBeside: boolean) => {
    if (item.types !== undefined) {
      type(THING_MARK + item.types);
      return;
    }
    onClose();
    item.run(isBeside);
  };
  const keyDown = (event: KeyboardEvent) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive(Math.max(0, Math.min(items.length - 1, active + step)));
      return;
    }
    if (event.key === "Backspace" && text === THING_MARK) {
      event.preventDefault();
      setText("");
    }
    if (event.key !== "Enter") return;
    event.preventDefault();
    const item = items[active];
    if (!item) return;
    if (event.shiftKey && item.add !== undefined) {
      item.add?.();
      input.current?.select();
    } else pick(item, event.ctrlKey || event.metaKey);
  };
  return (
    <div class={GOTO} role="dialog" aria-label="Go to a file or line">
      <label class={GOTO_BOX}>
        <Icon of={isThings ? Plus : Search} />
        <input
          ref={input}
          type="text"
          aria-label={isThings ? "Open something" : "Go to a file, or file:line"}
          placeholder={isThings ? THING_HINT : FILE_HINT}
          value={isThings ? text.slice(1) : text}
          onInput={(event) => {
            const typed = event.currentTarget.value;
            setText(isThings ? THING_MARK + typed : typed);
            setActive(null);
          }}
          onKeyDown={keyDown}
          onBlur={(event) => {
            const next = event.relatedTarget as Node | null;
            if (!next || !event.currentTarget.closest(".aa-goto")?.contains(next)) onClose();
          }}
        />
      </label>
      {isThings ? (
        <fieldset class={KINDS} aria-label="What to look for">
          {WANTED.map(({ key, label }) => (
            <button
              key={key}
              type="button"
              aria-pressed={kind === key}
              onClick={() => {
                setKind(key);
                setActive(null);
                input.current?.focus();
              }}
            >
              {label}
            </button>
          ))}
        </fieldset>
      ) : null}
      <ul class={GOTO_LIST} aria-label="Found">
        {items.map((item, index) => (
          <Fragment key={item.key}>
            {item.section && item.section !== items[index - 1]?.section ? (
              <li class={SECTION}>{item.section}</li>
            ) : null}
            <ItemLine item={item} isOn={index === active} onPick={(isBeside) => pick(item, isBeside)} />
          </Fragment>
        ))}
        {items.length ? null : <li class={`${QUIET} aa-goto-none tw:py-2 tw:px-2.5`}>{none}</li>}
      </ul>
      {listNote ? <div class={LIST_NOTE}>{listNote}</div> : null}
      {isThings && note ? <p class={NOTE}>{note}</p> : null}
      <p class={`aa-goto-help tw:m-0 tw:pt-1.5 tw:px-3.5 tw:pb-2.5 tw:[&]:text-[.74rem] ${QUIET}`}>{help}</p>
    </div>
  );
}
