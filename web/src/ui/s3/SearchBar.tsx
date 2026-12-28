/**
 * The S3 browser's search: one box that takes the whole search language (lib/nameQuery.ts), a Filters panel at its end
 * whose choices write terms into it (kind, type, size, when it changed, storage), with a guide to typing them and
 * whether subfolders are listed too, and under the box, while there's a search, where it looks and each term in words with a ✕. The box is the one record of a search:
 * every choice and ✕ only edits its text. "Describe it" takes a sentence instead and writes the search
 * (DescribeSearch.tsx): the box then holds the sentence, and the chips every term, plain words too.
 */

import { Search, SlidersHorizontal, TriangleAlert, X } from "lucide-preact";
import type { ComponentChildren } from "preact";
import { useRef, useState } from "preact/hooks";
import type { BrowsedEntry } from "../../api/types";
import { kindOfType } from "../../lib/fileKinds";
import { countClasses, countTypes, type Scope, type ScopeChoice } from "../../lib/folder";
import {
  isTermOn,
  parseQuery,
  pickedIn,
  type QueryTerm,
  type TermGroup,
  termWords,
  toggleTerm,
  withoutTerm,
  withPick,
} from "../../lib/nameQuery";
import { humanSize } from "../../lib/progress";
import { Icon } from "../Icon";
import { CHIP, SEG, SR } from "../look";
import { DESCRIBE_BUTTON, DescribeInput, DescribeLine, type Describing } from "./DescribeSearch";
import { FileIcon } from "./FileIcon";
import { useClickAway } from "./useClickAway";

const ROW = "aa-s3-search tw:flex tw:items-center tw:gap-2 tw:mb-2";
const FIND = [
  "aa-s3-find tw:[flex:1_1_auto] tw:min-w-[180px] tw:max-w-[640px] tw:flex tw:items-center tw:gap-2 tw:h-8",
  "tw:box-border tw:pl-2.5 tw:pr-1 tw:border tw:border-line-2 tw:rounded-lg tw:bg-surface tw:text-muted",
  "tw:[&:focus-within]:border-accent tw:[&:focus-within]:[outline:2px_solid_var(--accent-soft)]",
  "tw:[&_input]:flex-1 tw:[&_input]:min-w-0 tw:[&_input]:h-full tw:[&_input]:p-0 tw:[&_input]:border-0",
  "tw:[&_input]:[background:none] tw:[&_input]:text-ink tw:[&_input]:[font:.86rem_var(--mono)]",
  "tw:[&_input]:[font-feature-settings:'calt'_0,'liga'_0] tw:[&_input]:[outline:none]!",
  "tw:[&_input::-webkit-search-cancel-button]:hidden",
].join(" ");
const CLEAR = [
  "aa-s3-clear tw:inline-flex tw:items-center tw:justify-center tw:w-6 tw:h-6 tw:p-0 tw:border-0 tw:rounded-md",
  "tw:[background:none] tw:text-muted tw:cursor-pointer tw:hover:text-ink tw:hover:bg-paper-2",
].join(" ");
const FILTERS = [
  "aa-s3-filters tw:inline-flex tw:items-center tw:gap-1.5 tw:h-6 tw:px-2 tw:border-0 tw:rounded-md",
  "tw:[background:none] tw:text-muted tw:text-[.8rem] tw:cursor-pointer tw:hover:text-ink tw:hover:bg-paper-2",
  "tw:[&.aa-pressed]:text-accent tw:[&.aa-pressed]:bg-accent-soft",
].join(" ");
const COUNT = [
  "aa-s3-filter-count tw:inline-grid tw:place-items-center tw:min-w-[18px] tw:h-[18px] tw:px-1 tw:rounded-sm",
  "tw:bg-accent tw:text-surface tw:text-[.7rem] tw:font-semibold",
].join(" ");
const PANEL = [
  "aa-s3-filter-panel tw:absolute tw:-right-1 tw:top-[calc(100%_+_6px)] tw:z-30 tw:w-[420px] tw:max-w-[calc(100vw_-_40px)]",
  "tw:max-h-[70vh] tw:overflow-auto tw:p-4 tw:border tw:border-line tw:rounded-xl tw:bg-surface",
  "tw:text-ink tw:text-[.84rem]",
].join(" ");
const SECTION = "aa-s3-filter-part tw:mb-3.5 tw:last:mb-0";
const HEADING = "aa-s3-filter-head tw:m-0 tw:mb-1.5 tw:text-muted tw:text-[.7rem] tw:font-semibold";
const PICKS = "aa-s3-picks-row tw:flex tw:flex-wrap tw:gap-1.5";
const PICK = [
  CHIP,
  "tw:[.aa-s3-filter-panel_&]:py-[3px] tw:[.aa-s3-filter-panel_&]:px-2.5 tw:[.aa-s3-filter-panel_&]:text-[.8rem]",
].join(" ");
const GUIDE = [
  "aa-s3-guide tw:grid tw:grid-cols-[auto_1fr] tw:gap-x-3 tw:gap-y-0.5 tw:m-0 tw:p-0 tw:list-none",
  "tw:[&_button]:justify-self-start tw:[&_button]:p-0 tw:[&_button]:px-1.5 tw:[&_button]:border-0",
  "tw:[&_button]:rounded tw:[&_button]:bg-paper-2 tw:[&_button]:text-ink tw:[&_button]:cursor-pointer",
  "tw:[&_button]:[font:.8rem_var(--mono)] tw:[&_button]:leading-[1.7] tw:[&_button:hover]:text-accent",
  "tw:[&_span]:text-muted tw:[&_span]:leading-[1.7]",
].join(" ");
const TERMS = "aa-s3-terms tw:flex tw:flex-wrap tw:items-center tw:gap-1.5 tw:mb-2.5 tw:text-[.8rem]";
const TERM = [
  "aa-s3-term tw:inline-flex tw:items-center tw:gap-1 tw:py-[1px] tw:pl-2.5 tw:pr-0.5 tw:border",
  "tw:border-line-2 tw:rounded-full tw:bg-surface tw:text-ink",
  "tw:[&.aa-bad]:border-warn tw:[&.aa-bad]:bg-warn-soft tw:[&.aa-bad]:text-warn",
  "tw:[&_button]:inline-flex tw:[&_button]:p-0.5 tw:[&_button]:border-0 tw:[&_button]:rounded-sm",
  "tw:[&_button]:[background:none] tw:[&_button]:text-muted tw:[&_button]:cursor-pointer",
  "tw:[&_button:hover]:text-ink tw:[&_button:hover]:bg-paper-2",
].join(" ");
const TERM_ICON_SIZE = 12;
const TYPE_ICON_SIZE = 14;

interface Pick {
  label: string;
  raw: string;
}

const SHOW_PICKS: Pick[] = [
  { label: "All", raw: "" },
  { label: "Files", raw: "is:file" },
  { label: "Folders", raw: "is:folder" },
];
const SIZE_PICKS: Pick[] = [
  { label: "Any size", raw: "" },
  { label: "Over 1 MB", raw: ">1MB" },
  { label: "Over 100 MB", raw: ">100MB" },
  { label: "Over 1 GB", raw: ">1GB" },
  { label: "Under 1 KB", raw: "<1KB" },
];
const DATE_PICKS: Pick[] = [
  { label: "Any time", raw: "" },
  { label: "Last 24 hours", raw: "newer:24h" },
  { label: "Last 7 days", raw: "newer:7d" },
  { label: "Last 30 days", raw: "newer:30d" },
  { label: "Over 90 days ago", raw: "older:90d" },
];

interface Example {
  example: string;
  words: string;
}

const SYNTAX: Example[] = [
  { example: "report", words: "the name has the word" },
  { example: '"q3 report"', words: "the exact phrase" },
  { example: "-tmp", words: "leave out names with it (any term)" },
  { example: "part-0*", words: "a pattern for the whole name" },
  { example: "/^part-\\d+/", words: "a regular expression" },
  { example: "ext:csv", words: "a file type (or just .csv)" },
  { example: ">100MB", words: "a size: >, <, >=, <= with KB, MB, GB" },
  { example: "newer:7d", words: "changed in the last 7 days (h, d, w, mo)" },
  { example: "older:30d", words: "changed longer ago than that" },
  { example: "before:2026-01-01", words: "changed before a day (or after:)" },
  { example: "class:glacier", words: "a storage class; is:archived" },
  { example: "in:2026/", words: "its folder's path has the text" },
  { example: "is:file", words: "only files (or is:folder)" },
  { example: "has:newer:4h", words: "folders holding a file that fits (has:.csv, ...)" },
  { example: "only:older:30d", words: "folders where every file fits" },
  { example: "files:>100", words: "folders holding that many files" },
  { example: "is:folder >10GB", words: "a folder's total size, or its newest file's date" },
];

function count(amount: number, word: string): string {
  return `${amount.toLocaleString("en-US")} ${word}${amount === 1 ? "" : "s"}`;
}

/** Terms worth a chip: everything but plain words, which the box shows well enough. */
function chipTerms(text: string): QueryTerm[] {
  return parseQuery(text).filter((each) => each.kind !== "word" || each.negated);
}

function PickRow({
  picks,
  group,
  text,
  onText,
}: {
  picks: Pick[];
  group: TermGroup;
  text: string;
  onText: (text: string) => void;
}) {
  const picked = pickedIn(text, group);
  return (
    <div class={PICKS}>
      {picks.map((pick) => {
        const isOn = picked === pick.raw;
        return (
          <button
            key={pick.label}
            type="button"
            class={`${PICK}${isOn ? " aa-on" : ""}`}
            aria-pressed={isOn}
            onClick={() => onText(withPick(text, group, pick.raw))}
          >
            {pick.label}
          </button>
        );
      })}
    </div>
  );
}

function Part({ title, children }: { title: string; children: ComponentChildren }) {
  return (
    <section class={SECTION} aria-label={title}>
      <h3 class={HEADING}>{title}</h3>
      {children}
    </section>
  );
}

function TypePicks({
  entries,
  text,
  onText,
}: {
  entries: BrowsedEntry[];
  text: string;
  onText: (text: string) => void;
}) {
  const types = countTypes(entries);
  if (!types.length) return null;
  return (
    <Part title="Type">
      <div class={PICKS}>
        {types.map((type) => {
          const raw = `.${type.type}`;
          const isOn = isTermOn(text, raw);
          return (
            <button
              key={type.type}
              type="button"
              class={`${PICK}${isOn ? " aa-on" : ""}`}
              aria-pressed={isOn}
              title={`${count(type.files, "file")}, ${humanSize(type.bytes)}`}
              onClick={() => onText(toggleTerm(text, raw))}
            >
              <FileIcon kind={kindOfType(type.type)} size={TYPE_ICON_SIZE} />
              {`${raw} ${type.files.toLocaleString("en-US")}`}
            </button>
          );
        })}
      </div>
    </Part>
  );
}

function storageLabel(storage: string): string {
  if (storage === "archived") return "Archived";
  return storage
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/^\w/, (first) => first.toUpperCase());
}

function StoragePicks({
  entries,
  text,
  onText,
}: {
  entries: BrowsedEntry[];
  text: string;
  onText: (text: string) => void;
}) {
  const classes = countClasses(entries);
  const isAllStandard = classes.length === 1 && classes[0]?.storage === "STANDARD";
  if (!classes.length || isAllStandard) return null;
  return (
    <Part title="Storage">
      <div class={PICKS}>
        {classes.map((each) => {
          const raw = each.storage === "archived" ? "is:archived" : `class:${each.storage.toLowerCase()}`;
          const isOn = isTermOn(text, raw);
          return (
            <button
              key={each.storage}
              type="button"
              class={`${PICK}${isOn ? " aa-on" : ""}`}
              aria-pressed={isOn}
              onClick={() => onText(toggleTerm(text, raw))}
            >
              {`${storageLabel(each.storage)} ${each.files.toLocaleString("en-US")}`}
            </button>
          );
        })}
      </div>
    </Part>
  );
}

function Guide({ onExample }: { onExample: (example: string) => void }) {
  return (
    <Part title="Or type it">
      <ul class={GUIDE}>
        {SYNTAX.map((each) => [
          <li key={`${each.example}-code`} class="tw:contents">
            <button type="button" title="Add it to the search" onClick={() => onExample(each.example)}>
              {each.example}
            </button>
            <span>{each.words}</span>
          </li>,
        ])}
      </ul>
    </Part>
  );
}

/** Listing one level or everything below it: the addresses of both, '' where there's no choice (the buckets). */
export interface Subfolders {
  deep: boolean;
  oneLevel: string;
  everything: string;
}

function LevelPicks({ subfolders, onPick }: { subfolders: Subfolders; onPick: () => void }) {
  const { deep, oneLevel, everything } = subfolders;
  if (!everything) return null;
  const pick = (isOn: boolean) => ({
    class: `${PICK} tw:no-underline${isOn ? "" : " tw:text-ink"}${isOn ? " aa-on" : ""}`,
    "aria-current": isOn ? ("true" as const) : undefined,
    onClick: onPick,
  });
  return (
    <Part title="List">
      <div class={PICKS}>
        <a href={oneLevel} {...pick(!deep)}>
          This level
        </a>
        <a href={everything} title="Everything below this folder too" {...pick(deep)}>
          With subfolders
        </a>
      </div>
    </Part>
  );
}

interface FiltersProps {
  text: string;
  entries: BrowsedEntry[];
  onText: (text: string) => void;
  onExample: (example: string) => void;
  subfolders: Subfolders;
}

function Filters({ text, entries, onText, onExample, subfolders }: FiltersProps) {
  const [isOpen, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useClickAway(box, isOpen, () => setOpen(false));
  const asked = chipTerms(text).filter((each) => each.kind !== "problem").length;
  return (
    <div class="aa-s3-filters-box tw:relative tw:flex-none" ref={box}>
      <button
        type="button"
        class={`${FILTERS}${asked ? " aa-pressed" : ""}`}
        aria-expanded={isOpen}
        aria-haspopup="dialog"
        title="Narrow the list by kind, type, size, when it changed or storage"
        onClick={() => setOpen(!isOpen)}
      >
        <Icon of={SlidersHorizontal} />
        Filters
        {asked ? <span class={COUNT}>{asked}</span> : null}
      </button>
      {isOpen ? (
        <div class={PANEL} role="dialog" aria-label="Filters">
          <LevelPicks subfolders={subfolders} onPick={() => setOpen(false)} />
          <Part title="Show">
            <PickRow picks={SHOW_PICKS} group="show" text={text} onText={onText} />
          </Part>
          <TypePicks entries={entries} text={text} onText={onText} />
          <Part title="Size">
            <PickRow picks={SIZE_PICKS} group="size" text={text} onText={onText} />
          </Part>
          <Part title="Changed">
            <PickRow picks={DATE_PICKS} group="date" text={text} onText={onText} />
          </Part>
          <StoragePicks entries={entries} text={text} onText={onText} />
          <Guide
            onExample={(example) => {
              setOpen(false);
              onExample(example);
            }}
          />
        </div>
      ) : null}
    </div>
  );
}

/** Where the search box looks: this folder (the first choice, always), with its subfolders, or the whole bucket. */
function ScopeSwitch({
  scope,
  scopes,
  onScope,
}: {
  scope: Scope;
  scopes: ScopeChoice[];
  onScope: (scope: Scope) => void;
}) {
  return (
    <fieldset class={`${SEG} aa-s3-scope`} aria-label="Search in">
      {scopes.map((each) => (
        <button
          key={each.scope}
          type="button"
          class={each.scope === scope ? "aa-on" : ""}
          aria-pressed={each.scope === scope}
          title={each.scope === "here" ? "What's listed here" : "Every name below, read by many threads at once"}
          onClick={() => onScope(each.scope)}
        >
          {each.label}
        </button>
      ))}
    </fieldset>
  );
}

function TermChip({ term, onRemove }: { term: QueryTerm; onRemove: () => void }) {
  const words = termWords(term);
  const isProblem = term.kind === "problem";
  return (
    <span class={`${TERM}${isProblem ? " aa-bad" : ""}`} title={isProblem ? term.raw : `Typed as ${term.raw}`}>
      {isProblem ? <Icon of={TriangleAlert} /> : null}
      {isProblem ? `${term.raw}: ${words}` : words}
      <button type="button" aria-label={`Remove ${words}`} onClick={onRemove}>
        <Icon of={X} size={TERM_ICON_SIZE} alone />
      </button>
    </span>
  );
}

/** Says subfolders are listed too, with a ✕ that goes back to one level. */
function DeepChip({ href }: { href: string }) {
  return (
    <span class={`${TERM} aa-s3-deep`}>
      With subfolders
      <a class="tw:inline-flex tw:p-0.5 tw:text-muted tw:hover:text-ink" href={href} aria-label="List this level only">
        <Icon of={X} size={TERM_ICON_SIZE} alone />
      </a>
    </span>
  );
}

export interface SearchBarProps {
  text: string;
  entries: BrowsedEntry[];
  onText: (text: string) => void;
  scope: Scope;
  scopes: ScopeChoice[];
  onScope: (scope: Scope) => void;
  subfolders: Subfolders;
  /** The search in plain English; null where there's nothing to describe (the list of buckets). */
  describing: Describing | null;
  uri: string;
  /** What's listed or found, on the right of the box. */
  children?: ComponentChildren;
}

function DescribeButton({ describing, hasSearch }: { describing: Describing; hasSearch: boolean }) {
  const { isOn } = describing;
  return (
    <button
      type="button"
      class={`${DESCRIBE_BUTTON}${isOn ? " aa-pressed" : ""}`}
      title={
        isOn ? "Back to words and filters" : "Say what you want in a sentence, and the agent's model writes the search"
      }
      onClick={isOn ? describing.close : describing.open}
    >
      {isOn ? (hasSearch ? "Edit the search" : "Type filters") : "Describe it"}
    </button>
  );
}

export function SearchBar(props: SearchBarProps) {
  const { text, entries, onText, scope, scopes, onScope, subfolders, describing, uri, children } = props;
  const input = useRef<HTMLInputElement>(null);
  const terms = describing?.isOn ? parseQuery(text) : chipTerms(text);
  const isTyped = Boolean(text.trim());
  const hasScopes = isTyped && scopes.length > 1;
  /** A filter picked or a chip taken out edits the search itself, so a sentence being written gives way to it. */
  const edit = (edited: string) => {
    if (describing?.isOn) describing.close();
    onText(edited);
  };
  const addExample = (example: string) => {
    edit(`${text.trim()} ${example}`.trim());
    input.current?.focus();
  };
  return (
    <>
      <div class={ROW}>
        <div class={FIND}>
          <Icon of={Search} />
          {describing?.isOn ? (
            <>
              <DescribeInput describing={describing} />
              {isTyped ? (
                <button type="button" class={CLEAR} aria-label="Clear the search" onClick={() => edit("")}>
                  <Icon of={X} alone />
                </button>
              ) : null}
            </>
          ) : (
            <>
              <label class={SR} for="aa-s3-find">
                Search names
              </label>
              <input
                id="aa-s3-find"
                ref={input}
                type="search"
                value={text}
                spellcheck={false}
                autocomplete="off"
                placeholder="Search names, or try .csv >10MB newer:7d"
                onInput={(event) => onText(event.currentTarget.value)}
                onKeyDown={(event) => {
                  if (event.key === "Escape" && text) onText("");
                }}
              />
              {isTyped ? (
                <button type="button" class={CLEAR} aria-label="Clear the search" onClick={() => onText("")}>
                  <Icon of={X} alone />
                </button>
              ) : null}
            </>
          )}
          {describing ? <DescribeButton describing={describing} hasSearch={isTyped} /> : null}
          <Filters text={text} entries={entries} onText={edit} onExample={addExample} subfolders={subfolders} />
        </div>
        {children}
      </div>
      {terms.length || hasScopes || subfolders.deep ? (
        <div class={TERMS}>
          {hasScopes ? <ScopeSwitch scope={scope} scopes={scopes} onScope={onScope} /> : null}
          {subfolders.deep ? <DeepChip href={subfolders.oneLevel} /> : null}
          {terms.map((term) => (
            <TermChip key={term.raw} term={term} onRemove={() => edit(withoutTerm(text, term.raw))} />
          ))}
        </div>
      ) : null}
      {describing ? <DescribeLine describing={describing} uri={uri} /> : null}
    </>
  );
}
