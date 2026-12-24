/**
 * The page's one region picker: a field showing the region's flag, place and code that opens a list of every region
 * by area, the server's own and the ones picked lately first. Typing searches by city, country, flag or code; a pasted
 * ARN, console link or endpoint offers its region; a code the list doesn't know can be used as typed, with the
 * closest ones beside it. ↑ ↓ move, Enter picks, Esc or a click outside closes. Below 680px it opens as a sheet from
 * the bottom of the screen. `RegionTag` is the same region read-only, for tables and headings.
 */

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import { stepTo } from "../lib/choices";
import {
  EVERY_REGION,
  type LineGroup,
  lineValue,
  pickerLines,
  type RegionLine,
  regionOf,
  regionsFor,
  withRecent,
} from "../lib/regions";
import { Flag } from "./Flag";

const REGION_TAG = [
  "aa-region-tag tw:inline-flex tw:items-center tw:gap-[5px] tw:whitespace-nowrap",
  "tw:[vertical-align:baseline] tw:[&_code]:font-mono tw:[&_code]:text-[.92em] tw:[&_code]:text-muted",
].join(" ");
const RP_PLACE = [
  "aa-rp-place tw:[.aa-rp-field_&]:font-medium tw:[.aa-rp-field_&]:whitespace-nowrap",
  "tw:[.aa-rp-field_&]:overflow-hidden tw:[.aa-rp-field_&]:text-ellipsis",
  "tw:[.aa-rp-line.aa-picked_&]:text-accent-deep tw:[.aa-rp-line.aa-picked_&]:font-semibold",
  "tw:[.aa-rp-names_&]:text-[.9rem] tw:[.aa-rp-names_&]:font-medium",
].join(" ");
const RP_CODE = "aa-rp-code tw:[font:.8rem_var(--mono)] tw:text-muted tw:whitespace-nowrap";
const RP_NOTE = [
  "aa-rp-note tw:text-[.72rem] tw:text-muted tw:border tw:border-line-2 tw:rounded-full tw:py-0",
  "tw:px-1.5",
].join(" ");
const RP_LINE = [
  "aa-rp-line tw:grid tw:grid-cols-[auto_minmax(0,1fr)_auto] tw:items-center tw:gap-2.5 tw:py-1.5",
  "tw:px-2 tw:rounded-[7px] tw:cursor-pointer tw:[&.aa-marked]:bg-paper-2",
].join(" ");
const RP_COUNTRY = [
  "aa-rp-country tw:text-muted tw:text-[.76rem] tw:overflow-hidden tw:text-ellipsis",
  "tw:whitespace-nowrap",
].join(" ");
const RP_TAG = [
  "aa-rp-tag tw:text-[.7rem] tw:whitespace-nowrap tw:text-muted tw:border tw:border-line-2",
  "tw:rounded-full tw:py-0 tw:px-1.5 tw:[@media(max-width:680px)]:[&:not(.aa-rp-yours)]:hidden",
].join(" ");
const RP = "aa-rp tw:relative tw:inline-flex tw:flex-col tw:gap-[3px] tw:min-w-0 tw:[.aa-field-region_&]:flex";
const RP_FIELD = [
  "aa-rp-field tw:flex tw:items-center tw:gap-2 tw:min-w-[240px] tw:min-h-9 tw:py-[5px] tw:px-2.5",
  "tw:border tw:border-line-2 tw:rounded-lg tw:bg-surface tw:text-ink tw:[font-style:inherit]",
  "tw:[font-variant:inherit] tw:[font-weight:inherit] tw:leading-[inherit] tw:[font-family:inherit]",
  "tw:text-[.9rem] tw:text-left tw:cursor-pointer tw:[.aa-field-region_&]:min-w-0",
  "tw:[.aa-field-region_&]:bg-page tw:[&:hover:not(:disabled)]:border-accent",
  "tw:[.aa-rp.aa-open_&]:border-accent tw:focus-visible:[outline:2px_solid_var(--focus)]",
  "tw:focus-visible:[outline-offset:2px] tw:disabled:cursor-default tw:disabled:opacity-70",
  "tw:[@media(max-width:680px)]:min-w-0 tw:[@media(max-width:680px)]:w-full",
].join(" ");
const RP_CARET = [
  "aa-rp-caret tw:ml-auto tw:pl-1 tw:text-muted tw:text-[.8rem] tw:[transition:transform_.12s]",
  "tw:[.aa-rp.aa-open_&]:[transform:rotate(180deg)]",
].join(" ");
const RP_POP = [
  "aa-rp-pop tw:absolute tw:top-[100%] tw:left-0 tw:z-30 tw:flex tw:flex-col",
  "tw:w-[min(420px,calc(100vw_-_32px))] tw:max-h-[min(480px,70vh)] tw:mt-1.5 tw:border tw:border-line-2",
  "tw:rounded-[10px] tw:bg-surface tw:[box-shadow:0_10px_28px_rgba(20,16,12,.16)] tw:overflow-hidden",
  "tw:[@media(max-width:680px)]:fixed tw:[@media(max-width:680px)]:top-auto",
  "tw:[@media(max-width:680px)]:left-2 tw:[@media(max-width:680px)]:right-2",
  "tw:[@media(max-width:680px)]:bottom-[calc(8px_+_env(safe-area-inset-bottom,0px))]",
  "tw:[@media(max-width:680px)]:w-auto tw:[@media(max-width:680px)]:max-h-[72vh]",
].join(" ");
const RP_SEARCH = [
  "aa-rp-search tw:[.aa-rp-pop_&:is(html_*):is(input)]:w-auto tw:[.aa-rp-pop_&:is(input)]:m-2",
  "tw:[.aa-rp-pop_&:is(html_*):is(input)]:py-2 tw:[.aa-rp-pop_&:is(html_*):is(input)]:px-2.5",
  "tw:[.aa-rp-pop_&:is(input)]:border tw:[.aa-rp-pop_&:is(input)]:border-line-2",
  "tw:[.aa-rp-pop_&:is(input)]:rounded-[7px] tw:[.aa-rp-pop_&:is(input)]:bg-page",
  "tw:[.aa-rp-pop_&:is(input)]:text-ink tw:[.aa-rp-pop_&:is(html_*):is(input)]:[font:1rem_var(--sans)]",
  "tw:[.aa-rp-pop_&:is(html_*):is(html_*):focus:is(input)]:[outline:none]",
  "tw:[.aa-rp-pop_&:focus:is(input)]:border-accent",
  "tw:[.aa-rp-pop_&:is(html_*):is(html_*):focus-visible:is(input)]:[outline:none]",
  "tw:[.aa-rp-pop_&:focus-visible:is(input)]:border-accent",
].join(" ");
const RP_SAID = [
  "aa-rp-said tw:mt-0 tw:mx-2 tw:mb-1 tw:py-[7px] tw:px-2.5 tw:rounded-[7px] tw:bg-accent-soft",
  "tw:text-[.84rem] tw:[&_code]:font-mono",
].join(" ");
const RP_LIST = [
  "aa-rp-list tw:m-0 tw:list-none tw:[&_ul]:m-0 tw:[&_ul]:p-0 tw:[&_ul]:list-none tw:overflow-y-auto",
  "tw:pt-0 tw:px-1.5 tw:pb-1.5 tw:flex-1",
].join(" ");
const RP_HEAD = "aa-rp-head tw:block tw:pt-2 tw:px-2 tw:pb-[3px] tw:text-muted tw:text-[.74rem] tw:font-medium";
const RP_ABOUT = "aa-rp-about tw:m-0 tw:py-[7px] tw:px-3 tw:border-t tw:border-t-line tw:text-muted tw:text-[.78rem]";

const DOWN = "ArrowDown";
const UP = "ArrowUp";
const ENTER = "Enter";
const ESCAPE = "Escape";
const RECENT_KEY = "aa-regions";

function readRecent(): string[] {
  try {
    const kept = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(kept) ? kept.filter((code): code is string => typeof code === "string") : [];
  } catch {
    return [];
  }
}

function keepRecent(code: string): void {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(withRecent(readRecent(), code)));
  } catch {
    // A browser that keeps nothing still picks; the list just has no recent regions.
  }
}

export interface RegionPickerProps {
  /** What the field is for, on its label; its ids start with `id`. */
  label: string;
  id: string;
  /** The region picked: '' for the server's own, `EVERY_REGION` for every one. */
  value: string;
  /** The server's own region ('' when boto3 has none), offered first and shown when nothing's picked. */
  yours: string;
  /** Called with the code picked, or '' when it's the server's own. */
  onPick: (code: string) => void;
  /** The regions to offer (every region the page knows when none are given). */
  choices?: readonly string[] | undefined;
  /** Whether "Every region" is a choice. */
  allowAll?: boolean;
  /** What the page already knows each region holds, shown on its line: `{"us-east-1": 14}`. */
  counts?: Record<string, number> | undefined;
  /** What the counts count, in the singular: 'function'. */
  countWord?: string;
  disabled?: boolean | undefined;
}

/** A region read-only, as a small pill: its flag, place and code (the code alone with `codeOnly`, no tooltip of its own with `plain`). */
export function RegionTag({
  code,
  codeOnly = false,
  plain = false,
}: {
  code: string;
  codeOnly?: boolean;
  plain?: boolean;
}) {
  const region = regionOf(code);
  const isNamed = region.place !== code;
  const title = isNamed ? `${region.awsName}, ${region.code}` : code;
  return (
    <span class={REGION_TAG} title={plain ? undefined : title}>
      <Flag country={region.flag} />
      {isNamed && !codeOnly ? <span class="aa-region-place tw:text-ink">{region.place}</span> : null}
      {isNamed && !codeOnly ? " " : null}
      <code>{code}</code>
    </span>
  );
}

function countText(count: number | undefined, word: string): string {
  if (!count) return "";
  return `${count.toLocaleString("en-US")} ${word}${count === 1 ? "" : "s"}`;
}

/** What the field shows: the region picked, the server's own when none is, or every region. */
function Face({ value, yours }: { value: string; yours: string }) {
  if (value === EVERY_REGION) {
    return (
      <>
        <Flag country="" large />
        <span class={RP_PLACE}>Every region</span>
      </>
    );
  }
  const code = value || yours;
  if (!code) {
    return (
      <>
        <Flag country="" large />
        <span class={RP_PLACE}>Pick a region</span>
      </>
    );
  }
  const region = regionOf(code);
  return (
    <>
      <Flag country={region.flag} large />
      {region.place === code ? null : <span class={RP_PLACE}>{region.place}</span>}
      <code class={RP_CODE}>{code}</code>
      {value ? null : <span class={RP_NOTE}>default</span>}
    </>
  );
}

/** A line's text under the list for the one the arrow keys or the pointer are on. */
function aboutLine(line: RegionLine | undefined): string {
  if (!line) return "↑ ↓ move · Enter picks · Esc closes";
  if (line.kind === "every") return "Reads each region in turn, so it's slower.";
  if (line.kind === "typed") return `${line.code} isn't in the page's list of regions: it's sent as typed.`;
  const { region } = line;
  return region.optIn ? `${region.awsName} · opt-in: an account turns it on first` : region.awsName;
}

interface LineProps {
  id: string;
  line: RegionLine;
  isMarked: boolean;
  isPicked: boolean;
  yours: string;
  count: string;
  onPick: () => void;
  onPoint: () => void;
}

function Line({ id, line, isMarked, isPicked, yours, count, onPick, onPoint }: LineProps) {
  const item = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (isMarked) item.current?.scrollIntoView({ block: "nearest" });
  }, [isMarked]);
  const region = line.kind === "region" ? line.region : null;
  const code = lineValue(line);
  return (
    // biome-ignore lint/a11y/useFocusableInteractive: focus stays in the search box (aria-activedescendant)
    // biome-ignore lint/a11y/useKeyWithClickEvents: the search box's ↑ ↓ and Enter pick it from the keyboard
    <li
      ref={item}
      id={id}
      // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: an option of the picker's listbox
      role="option"
      aria-selected={isPicked}
      class={`${RP_LINE}${isMarked ? " aa-marked" : ""}${isPicked ? " aa-picked" : ""}`}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onPick}
      onMouseMove={onPoint}
    >
      <Flag country={region?.flag ?? ""} />
      <span class="aa-rp-names tw:flex tw:flex-col tw:min-w-0 tw:leading-[1.3]">
        <span class={RP_PLACE}>
          {line.kind === "every" ? "Every region" : (region?.place ?? code)}
          {isPicked ? <span class="aa-rp-tick tw:text-accent"> ✓</span> : null}
        </span>
        <span class={RP_COUNTRY}>
          {line.kind === "every" ? "One after another" : line.kind === "typed" ? "Use as typed" : region?.country}
        </span>
      </span>
      <span class="aa-rp-tags tw:flex tw:items-center tw:justify-end tw:gap-1.5">
        {code === yours ? (
          <span class={`${RP_TAG} aa-rp-yours tw:[&]:border-transparent tw:bg-accent-soft tw:[&]:text-accent-deep`}>
            yours
          </span>
        ) : null}
        {count ? (
          <span class={`${RP_TAG} aa-rp-count tw:[&]:border-transparent tw:bg-paper-2 tw:[&]:text-ink`}>{count}</span>
        ) : null}
        {region?.optIn ? <span class={RP_TAG}>opt-in</span> : null}
        {line.kind === "region" ? <code class={RP_CODE}>{code}</code> : null}
      </span>
    </li>
  );
}

/** Closes the list on a press anywhere outside `box` while it's open. */
export function useOutsideClick(box: { current: HTMLElement | null }, isOpen: boolean, onOutside: () => void): void {
  const latest = useRef(onOutside);
  latest.current = onOutside;
  useEffect(() => {
    if (!isOpen) return;
    const pressed = (event: PointerEvent) => {
      if (box.current && !box.current.contains(event.target as Node)) latest.current();
    };
    document.addEventListener("pointerdown", pressed);
    return () => document.removeEventListener("pointerdown", pressed);
  }, [isOpen, box]);
}

function flatLines(groups: LineGroup[]): RegionLine[] {
  return groups.flatMap((group) => group.lines);
}

/** A field that picks one region, searched by city, country or code, or read from a pasted ARN. */
export function RegionPicker(props: RegionPickerProps) {
  const { label, id, value, yours, onPick, choices, allowAll = false, counts, countWord = "", disabled } = props;
  const [isOpen, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [marked, setMarked] = useState(-1);
  const box = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLButtonElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const listId = `${id}-regions`;
  const current = value || yours;

  const regions = useMemo(() => regionsFor(choices), [choices]);
  const recent = useMemo(() => (isOpen ? readRecent() : []), [isOpen]);
  const lines = pickerLines(regions, { query, yours, recent, allowAll });
  const flat = flatLines(lines.groups);

  const close = (refocus: boolean) => {
    setOpen(false);
    if (refocus) field.current?.focus();
  };
  const open = () => {
    if (disabled) return;
    setQuery("");
    const starting = flatLines(pickerLines(regions, { query: "", yours, recent: readRecent(), allowAll }).groups);
    setMarked(
      Math.max(
        0,
        starting.findIndex((line) => lineValue(line) === current),
      ),
    );
    setOpen(true);
  };
  const pick = (line: RegionLine | undefined) => {
    if (!line) return;
    const code = lineValue(line);
    keepRecent(code);
    const picked = code === yours ? "" : code;
    if (picked !== value) onPick(picked);
    close(true);
  };

  useOutsideClick(box, isOpen, () => close(false));
  useLayoutEffect(() => {
    if (isOpen) search.current?.focus();
  }, [isOpen]);

  const keyed = (event: KeyboardEvent) => {
    if (event.key === DOWN || event.key === UP) {
      event.preventDefault();
      setMarked((now) => stepTo(now, event.key === DOWN ? 1 : -1, flat.length));
    } else if (event.key === ENTER) {
      event.preventDefault();
      pick(flat[marked]);
    } else if (event.key === ESCAPE) {
      event.preventDefault();
      event.stopPropagation();
      close(true);
    }
  };
  const fieldKeyed = (event: KeyboardEvent) => {
    if (event.key !== DOWN && event.key !== UP) return;
    event.preventDefault();
    open();
  };

  let index = 0;
  return (
    <div class={`${RP}${isOpen ? " aa-open" : ""}`} ref={box}>
      <span
        class="aa-rp-label tw:text-muted tw:text-[.8rem] tw:[.aa-field-region_&]:[font:.8rem_var(--mono)]"
        id={`${id}-label`}
      >
        {label}
      </span>
      <button
        ref={field}
        id={id}
        class={RP_FIELD}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-labelledby={`${id}-label ${id}`}
        title={current ? regionOf(current).awsName : undefined}
        disabled={disabled}
        onClick={() => (isOpen ? close(false) : open())}
        onKeyDown={fieldKeyed}
      >
        <Face value={value} yours={yours} />
        <span class={RP_CARET} aria-hidden="true">
          ▾
        </span>
      </button>
      {isOpen ? (
        <div class={RP_POP}>
          <input
            ref={search}
            class={RP_SEARCH}
            type="text"
            aria-label="Search regions by city, country or code"
            aria-controls={listId}
            aria-activedescendant={flat[marked] ? `${listId}-${marked}` : undefined}
            placeholder="City, country or code, or paste an ARN"
            autocomplete="off"
            spellcheck={false}
            value={query}
            onInput={(event) => {
              setQuery(event.currentTarget.value);
              setMarked(0);
            }}
            onKeyDown={keyed}
          />
          {lines.pasted ? (
            <p class={RP_SAID}>
              Found <code>{lines.pasted}</code> in what you pasted.
            </p>
          ) : null}
          {lines.missed ? (
            <p class={RP_SAID}>
              No region called “{lines.missed}”. Try a city (Frankfurt), a country (Japan) or a code (eu-central-1).
            </p>
          ) : null}
          {/* biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: the picker's list */}
          <ul class={RP_LIST} id={listId} role="listbox" aria-label={label}>
            {lines.groups.map((group) => (
              <li key={group.title} class="aa-rp-group" role="presentation">
                <span class={RP_HEAD} aria-hidden="true">
                  {group.title}
                </span>
                <ul role="presentation">
                  {group.lines.map((line) => {
                    const place = index++;
                    const code = lineValue(line);
                    return (
                      <Line
                        key={`${group.title}-${code}`}
                        id={`${listId}-${place}`}
                        line={line}
                        isMarked={place === marked}
                        isPicked={code === current}
                        yours={yours}
                        count={countText(counts?.[code], countWord)}
                        onPick={() => pick(line)}
                        onPoint={() => setMarked(place)}
                      />
                    );
                  })}
                </ul>
              </li>
            ))}
          </ul>
          <p class={RP_ABOUT}>{aboutLine(flat[marked])}</p>
        </div>
      ) : null}
    </div>
  );
}
