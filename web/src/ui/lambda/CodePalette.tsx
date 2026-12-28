/**
 * The editor's one box to type in (Ctrl P): a file of any function open by part of its name, 'parse.py:12' for a line of
 * it and ':40' for a line of the file shown; '>' for a command (Ctrl Shift P), a theme being shown while it's pointed
 * at. Adding functions (Ctrl O, or '+' typed) is the same box: Enter opens one, Ctrl Enter opens it beside, and Shift
 * Enter or a line's Add button adds it and leaves the box open for the next. A function that isn't open is found by its
 * name among the files too. The arrow keys move and Esc closes.
 */

import type { LucideIcon } from "lucide-preact";
import { Check, CornerDownRight, FileText, Palette, Plus, Search, SquareFunction, Terminal } from "lucide-preact";
import type { ComponentChildren } from "preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import type { Resource, ResourceIndex } from "../../api/types";
import { readGoTo } from "../../lib/codeEditor";
import { findEverywhere, functionAsked, functionLabel, MOST_FUNCTIONS, relatedFirst } from "../../lib/codeWorkspace";
import { EDITOR_THEMES } from "../../lib/editorTheme";
import { LAMBDA } from "../../lib/pages";
import { rankResources } from "../../lib/search";
import { codeLook, indexes, keepIndex, setCodeLook, themePreview } from "../../state";
import { Icon } from "../Icon";
import { QUIET } from "../look";
import { SmallTrouble } from "../nim/Said";
import { useReads } from "../useRead";
import type { OpenFunction } from "./useEditorPanes";

const GOTO = [
  "aa-goto tw:absolute tw:top-14 tw:left-[50%] tw:z-20 tw:w-[min(600px,calc(100%_-_32px))]",
  "tw:[transform:translateX(-50%)] tw:border tw:border-line-2 tw:rounded-xl tw:bg-surface",
  "tw:[box-shadow:0_18px_50px_rgb(0_0_0_/_18%)] tw:overflow-hidden",
].join(" ");
const GOTO_BOX = [
  "aa-goto-box tw:flex tw:items-center tw:gap-2 tw:py-2.5 tw:px-3 tw:border-b tw:border-b-line",
  "tw:text-muted tw:[&_input]:flex-1 tw:[&_input]:min-w-0 tw:[&_input]:border-0",
  "tw:[&_input]:[outline:none]! tw:[&_input]:[background:none] tw:[&_input]:text-ink",
  "tw:[&_input]:[font:.9rem_var(--mono)]",
].join(" ");
const GOTO_LIST = [
  "aa-goto-list tw:max-h-[50vh] tw:m-0 tw:p-1.5 tw:overflow-auto tw:list-none tw:[&_button]:flex",
  "tw:[&_button]:w-full tw:[&_button]:items-center tw:[&_button]:gap-2 tw:[&_button]:py-[7px]",
  "tw:[&_button]:px-2.5 tw:[&_button]:border-0 tw:[&_button]:rounded-lg tw:[&_button]:[background:none]",
  "tw:[&_button]:text-ink tw:[&_button]:[font:.84rem_var(--sans)] tw:[&_button]:text-left",
  "tw:[&_button]:cursor-pointer tw:[&_li.aa-on_button]:bg-accent-soft",
  "tw:[&_button:hover]:bg-accent-soft",
].join(" ");
const DETAIL = `${QUIET} tw:min-w-0 tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap`;
const TAIL = `${QUIET} aa-goto-kind tw:ml-auto tw:flex-none`;

const ADD = [
  "aa-goto-add tw:[li_>_&]:absolute tw:[li_>_&]:right-1.5 tw:[li_>_&]:top-1 tw:[li_>_&]:w-auto tw:[li_>_&]:py-[3px]",
  "tw:[li_>_&]:px-2 tw:[li_>_&]:gap-0 tw:[li_>_&]:border tw:[li_>_&]:border-line-2 tw:[li_>_&]:bg-surface",
  "tw:[li_>_&]:rounded-md tw:[li_>_&]:[font:.76rem_var(--sans)] tw:[li_>_&:hover]:border-accent",
].join(" ");
const ADDED = [
  "aa-goto-added tw:absolute tw:right-3.5 tw:top-2 tw:text-ok tw:[font:.76rem_var(--sans)] tw:pointer-events-none",
].join(" ");

export const COMMAND_MARK = ">";
export const FUNCTION_MARK = "+";

/** Something the editor does, by name, with the keys that do it. */
export interface EditorCommand {
  label: string;
  keys?: string;
  run: () => void;
}

interface Item {
  key: string;
  icon: LucideIcon;
  label: string;
  detail?: string;
  tail?: string;
  /** The theme shown while it's pointed at. */
  theme?: string;
  /** Adds it and leaves the box open; null once it's added. */
  add?: (() => void) | null;
  run: (isBeside: boolean) => void;
}

/** What the box lists for what's typed, what it says when that's nothing, and the keys it takes. */
interface Found {
  items: Item[];
  none: ComponentChildren;
  help: string;
}

interface PaletteProps {
  /** What the box starts with: '' for files, COMMAND_MARK or FUNCTION_MARK. */
  start: string;
  open: OpenFunction[];
  /** The function whose file is in front, whose files lead. */
  shown: string;
  commands: EditorCommand[];
  onOpen: (of: string, file: string, line: number, isBeside: boolean) => void;
  onAdd: (of: string, isBeside: boolean) => void;
  /** Opens a function's files without showing one. */
  onKeep: (of: string) => void;
  /** What adding a function does here, said under the list; '' when there's nothing to say. */
  note: string;
  onClose: () => void;
}

const NOTE = "aa-goto-note tw:m-0 tw:py-2 tw:px-3.5 tw:border-t tw:border-t-line tw:text-ink tw:text-[.8rem]";

const FILE_KEYS = "Enter opens · Ctrl Enter opens beside · > for commands · Ctrl O adds a function";
const FILE_HINT = "Go to a file, or parse.py:12, or :40 for a line";
const FUNCTION_HINT = "Add a function: its name, ARN or console link";
const COMMAND_KEYS = "Enter runs · ↑ ↓ move · Esc closes";
const FUNCTION_KEYS = "Enter opens · Ctrl Enter opens beside · Shift Enter adds it and goes on · Esc closes";

function baseName(path: string): string {
  return path.split("/").pop() ?? path;
}

type FunctionNames = ReturnType<typeof useFunctionNames>;

const MOST_OFFERED = 4;

function functionItem({ open, onAdd, onKeep }: PaletteProps, { name, detail }: Resource): Item {
  const isOpen = open.some(({ of }) => of === name);
  return {
    key: `function-${name}`,
    icon: SquareFunction,
    label: name,
    detail,
    add: isOpen ? null : () => onKeep(name),
    run: (isBeside) => onAdd(name, isBeside),
  };
}

/** The functions not open whose names hold what's typed, offered after the files. */
function offeredFunctions(props: PaletteProps, { index }: FunctionNames, query: string): Item[] {
  if (!query || !index || props.open.length >= MOST_FUNCTIONS) return [];
  const others = index.resources.filter(({ name }) => !props.open.some(({ of }) => of === name));
  return rankResources(others, query, MOST_OFFERED).map((each) => functionItem(props, each));
}

function foundFiles(props: PaletteProps, names: FunctionNames, text: string): Found {
  const { open, shown, onOpen } = props;
  const { query, line } = readGoTo(text);
  if (!query && line) {
    const item = { key: "line", icon: CornerDownRight, label: `Line ${line} of the file shown` };
    return { items: [{ ...item, run: () => onOpen(shown, "", line, false) }], none: null, help: FILE_KEYS };
  }
  const packages = new Map(open.map(({ of, page }) => [of, page?.files ?? []]));
  const files = findEverywhere(packages, query, shown).map(({ of, path, kind }) => ({
    key: `${of}/${path}`,
    icon: FileText,
    label: baseName(path),
    detail: path.includes("/") ? path : "",
    tail: [kind === "library" ? "library" : "", open.length > 1 ? functionLabel(of) : ""].filter(Boolean).join(" · "),
    run: (isBeside: boolean) => onOpen(of, path, line, isBeside),
  }));
  const items = [...files, ...offeredFunctions(props, names, query)];
  return { items, none: "No file or function's name holds that.", help: FILE_KEYS };
}

function foundCommands(commands: EditorCommand[], text: string): Found {
  const themes: Item[] = EDITOR_THEMES.map(({ key, label }) => ({
    key: `theme-${key}`,
    icon: Palette,
    label: `Color theme: ${label}`,
    tail: codeLook.value.theme === key ? "in use" : "",
    theme: key,
    run: () => setCodeLook({ theme: key }),
  }));
  const named = commands.map(({ label, keys = "", run }) => ({ key: label, icon: Terminal, label, tail: keys, run }));
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  const items = [...named, ...themes].filter(({ label }) => words.every((word) => label.toLowerCase().includes(word)));
  return { items, none: "No command is called that.", help: COMMAND_KEYS };
}

/** The region's functions, read the first time they're asked for. */
function useFunctionNames(isWanted: boolean): { index: ResourceIndex | undefined; error: string } {
  const known = indexes.value.get(LAMBDA);
  const address = `api/resources/${LAMBDA}`;
  const read = useReads<ResourceIndex>(isWanted && !known ? [address] : []).get(address);
  useEffect(() => {
    if (read?.data) keepIndex(read.data);
  }, [read?.data]);
  return { index: known ?? read?.data ?? undefined, error: read?.error ?? "" };
}

function foundFunctions(props: PaletteProps, { index, error }: FunctionNames, text: string): Found {
  const { open, shown } = props;
  const help = FUNCTION_KEYS;
  if (open.length >= MOST_FUNCTIONS) {
    return { items: [], none: `${MOST_FUNCTIONS} functions are open. Close one to open another.`, help };
  }
  if (error) return { items: [], none: <SmallTrouble class="">{error}</SmallTrouble>, help };
  if (!index) return { items: [], none: "Reading your functions' names…", help };
  const offered = text ? index.resources : index.resources.filter(({ name }) => name !== shown);
  const items = rankResources(relatedFirst(offered, shown), functionAsked(text)).map((each) =>
    functionItem(props, each),
  );
  return { items, none: "No function's name holds that.", help };
}

function useFound(props: PaletteProps, text: string): Found {
  const isFunctions = text.startsWith(FUNCTION_MARK);
  const isCommands = text.startsWith(COMMAND_MARK);
  const names = useFunctionNames(isFunctions || (!isCommands && text !== ""));
  if (isFunctions) return foundFunctions(props, names, text.slice(1).trim());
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
        <Icon of={item.icon} />
        <span class="aa-goto-name tw:font-mono tw:flex-none">{item.label}</span>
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
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => input.current?.focus(), []);
  const { items, none, help } = useFound(props, text);
  const isFunctions = text.startsWith(FUNCTION_MARK);
  usePreview(items[active]?.theme ?? "");

  const pick = (item: Item, isBeside: boolean) => {
    onClose();
    item.run(isBeside);
  };
  const keyDown = (event: KeyboardEvent) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive((at) => Math.max(0, Math.min(items.length - 1, at + step)));
      return;
    }
    if (event.key === "Backspace" && text === FUNCTION_MARK) {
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
        <Icon of={isFunctions ? Plus : Search} />
        <input
          ref={input}
          type="text"
          aria-label={isFunctions ? "Add a function" : "Go to a file, or file:line"}
          placeholder={isFunctions ? FUNCTION_HINT : FILE_HINT}
          value={isFunctions ? text.slice(1) : text}
          onInput={(event) => {
            const typed = event.currentTarget.value;
            setText(isFunctions ? FUNCTION_MARK + typed : typed);
            setActive(0);
          }}
          onKeyDown={keyDown}
          onBlur={(event) => {
            const next = event.relatedTarget as Node | null;
            if (!next || !event.currentTarget.closest(".aa-goto")?.contains(next)) onClose();
          }}
        />
      </label>
      <ul class={GOTO_LIST} aria-label="Found">
        {items.map((item, index) => (
          <ItemLine key={item.key} item={item} isOn={index === active} onPick={(isBeside) => pick(item, isBeside)} />
        ))}
        {items.length ? null : <li class={`${QUIET} aa-goto-none tw:py-2 tw:px-2.5`}>{none}</li>}
      </ul>
      {isFunctions && note ? <p class={NOTE}>{note}</p> : null}
      <p class={`aa-goto-help tw:m-0 tw:pt-1.5 tw:px-3.5 tw:pb-2.5 tw:[&]:text-[.74rem] ${QUIET}`}>{help}</p>
    </div>
  );
}
