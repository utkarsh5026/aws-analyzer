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

/** A region read-only, as a small pill: its flag, place and code (the code alone with `codeOnly`). */
export function RegionTag({ code, codeOnly = false }: { code: string; codeOnly?: boolean }) {
  const region = regionOf(code);
  const isNamed = region.place !== code;
  return (
    <span class="aa-region-tag" title={isNamed ? `${region.awsName}, ${region.code}` : code}>
      <Flag country={region.flag} />
      {isNamed && !codeOnly ? <span class="aa-region-place">{region.place}</span> : null}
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
        <span class="aa-rp-place">Every region</span>
      </>
    );
  }
  const code = value || yours;
  if (!code) {
    return (
      <>
        <Flag country="" large />
        <span class="aa-rp-place">boto3's default</span>
      </>
    );
  }
  const region = regionOf(code);
  return (
    <>
      <Flag country={region.flag} large />
      {region.place === code ? null : <span class="aa-rp-place">{region.place}</span>}
      <code class="aa-rp-code">{code}</code>
      {value ? null : <span class="aa-rp-note">default</span>}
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
      class={`aa-rp-line${isMarked ? " aa-marked" : ""}${isPicked ? " aa-picked" : ""}`}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onPick}
      onMouseMove={onPoint}
    >
      <Flag country={region?.flag ?? ""} />
      <span class="aa-rp-names">
        <span class="aa-rp-place">
          {line.kind === "every" ? "Every region" : (region?.place ?? code)}
          {isPicked ? <span class="aa-rp-tick"> ✓</span> : null}
        </span>
        <span class="aa-rp-country">
          {line.kind === "every" ? "One after another" : line.kind === "typed" ? "Use as typed" : region?.country}
        </span>
      </span>
      <span class="aa-rp-tags">
        {code === yours ? <span class="aa-rp-tag aa-rp-yours">yours</span> : null}
        {count ? <span class="aa-rp-tag aa-rp-count">{count}</span> : null}
        {region?.optIn ? <span class="aa-rp-tag">opt-in</span> : null}
        {line.kind === "region" ? <code class="aa-rp-code">{code}</code> : null}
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
    <div class={`aa-rp${isOpen ? " aa-open" : ""}`} ref={box}>
      <span class="aa-rp-label" id={`${id}-label`}>
        {label}
      </span>
      <button
        ref={field}
        id={id}
        class="aa-rp-field"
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
        <span class="aa-rp-caret" aria-hidden="true">
          ▾
        </span>
      </button>
      {isOpen ? (
        <div class="aa-rp-pop">
          <input
            ref={search}
            class="aa-rp-search"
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
            <p class="aa-rp-said">
              Found <code>{lines.pasted}</code> in what you pasted.
            </p>
          ) : null}
          {lines.missed ? (
            <p class="aa-rp-said">
              No region called “{lines.missed}”. Try a city (Frankfurt), a country (Japan) or a code (eu-central-1).
            </p>
          ) : null}
          {/* biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: the picker's list */}
          <ul class="aa-rp-list" id={listId} role="listbox" aria-label={label}>
            {lines.groups.map((group) => (
              <li key={group.title} class="aa-rp-group" role="presentation">
                <span class="aa-rp-head" aria-hidden="true">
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
          <p class="aa-rp-about">{aboutLine(flat[marked])}</p>
        </div>
      ) : null}
    </div>
  );
}
