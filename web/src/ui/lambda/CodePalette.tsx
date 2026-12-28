/**
 * The editor's one box to type in (Ctrl P): a file of any function open by part of its name, 'parse.py:12' for a line of
 * it and ':40' for a line of the file shown; '>' for a command (Ctrl Shift P), a theme being shown while it's pointed
 * at; '+' for another function to open. Enter opens, Ctrl Enter opens beside, the arrow keys move and Esc closes.
 */

import type { LucideIcon } from "lucide-preact";
import { CornerDownRight, FileText, Palette, Search, SquareFunction, Terminal } from "lucide-preact";
import type { ComponentChildren } from "preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import type { ResourceIndex } from "../../api/types";
import { readGoTo } from "../../lib/codeEditor";
import { findEverywhere, MOST_FUNCTIONS } from "../../lib/codeWorkspace";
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
  "tw:[&_input]:[outline:none] tw:[&_input]:[background:none] tw:[&_input]:text-ink",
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
  onClose: () => void;
}

const FILE_KEYS = "Enter opens · Ctrl Enter opens beside · > for commands · + for another function · Esc closes";
const COMMAND_KEYS = "Enter runs · ↑ ↓ move · Esc closes";
const FUNCTION_KEYS = "Enter opens its code · Ctrl Enter opens it beside · ↑ ↓ move · Esc closes";

function baseName(path: string): string {
  return path.split("/").pop() ?? path;
}

function foundFiles({ open, shown, onOpen }: PaletteProps, text: string): Found {
  const { query, line } = readGoTo(text);
  if (!query && line) {
    const item = { key: "line", icon: CornerDownRight, label: `Line ${line} of the file shown` };
    return { items: [{ ...item, run: () => onOpen(shown, "", line, false) }], none: null, help: FILE_KEYS };
  }
  const packages = new Map(open.map(({ of, page }) => [of, page?.files ?? []]));
  const items = findEverywhere(packages, query, shown).map(({ of, path, kind }) => ({
    key: `${of}/${path}`,
    icon: FileText,
    label: baseName(path),
    detail: path.includes("/") ? path : "",
    tail: [kind === "library" ? "library" : "", open.length > 1 ? of : ""].filter(Boolean).join(" · "),
    run: (isBeside: boolean) => onOpen(of, path, line, isBeside),
  }));
  return { items, none: "No file's name holds that.", help: FILE_KEYS };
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

function foundFunctions(
  { open, onAdd }: PaletteProps,
  { index, error }: ReturnType<typeof useFunctionNames>,
  text: string,
): Found {
  const help = FUNCTION_KEYS;
  if (open.length >= MOST_FUNCTIONS) {
    return { items: [], none: `${MOST_FUNCTIONS} functions are open. Close one to open another.`, help };
  }
  if (error) return { items: [], none: <SmallTrouble class="">{error}</SmallTrouble>, help };
  if (!index) return { items: [], none: "Reading your functions' names…", help };
  const others = index.resources.filter(({ name }) => !open.some(({ of }) => of === name));
  const items = rankResources(others, text).map(({ name, detail }) => ({
    key: name,
    icon: SquareFunction,
    label: name,
    detail,
    run: (isBeside: boolean) => onAdd(name, isBeside),
  }));
  return { items, none: "No other function's name holds that.", help };
}

function useFound(props: PaletteProps, text: string): Found {
  const isFunctions = text.startsWith(FUNCTION_MARK);
  const names = useFunctionNames(isFunctions);
  if (isFunctions) return foundFunctions(props, names, text.slice(1).trim());
  if (text.startsWith(COMMAND_MARK)) return foundCommands(props.commands, text.slice(1));
  return foundFiles(props, text);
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
    <li class={isOn ? "aa-on" : ""} ref={line}>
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
    </li>
  );
}

export function CodePalette(props: PaletteProps) {
  const { start, onClose } = props;
  const [text, setText] = useState(start);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => input.current?.focus(), []);
  const { items, none, help } = useFound(props, text);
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
    if (event.key !== "Enter") return;
    event.preventDefault();
    const item = items[active];
    if (item) pick(item, event.ctrlKey || event.metaKey);
  };
  return (
    <div class={GOTO} role="dialog" aria-label="Go to a file or line">
      <label class={GOTO_BOX}>
        <Icon of={Search} />
        <input
          ref={input}
          type="text"
          aria-label="Go to a file, or file:line"
          placeholder="Go to a file, or parse.py:12, or :40 for a line"
          value={text}
          onInput={(event) => {
            setText(event.currentTarget.value);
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
      <p class={`aa-goto-help tw:m-0 tw:pt-1.5 tw:px-3.5 tw:pb-2.5 tw:[&]:text-[.74rem] ${QUIET}`}>{help}</p>
    </div>
  );
}
