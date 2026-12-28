/**
 * The editor's side: the files of everything open, a tree each under its name with its service's icon (a function's
 * package, a state machine's definition, the files open from a bucket), and a search across all of them. A line folds its
 * files, opens it beside the file in front, and closes it (a function page's own stays). "Open something" opens the box
 * that finds more.
 */

import { ChevronDown, ChevronRight, Columns2, Plus, X } from "lucide-preact";
import { useMemo, useState } from "preact/hooks";
import { filesWarned } from "../../lib/codeEditor";
import { functionLabel, withoutFunction } from "../../lib/codeWorkspace";
import { isFunctionThing, KIND_WORDS, searchTexts, thingKind, thingName, uriOf } from "../../lib/editorThings";
import { useS3Texts } from "../editor/useS3Texts";
import { Icon } from "../Icon";
import { B_NOTE, QUIET, STATUS } from "../look";
import { SmallTrouble } from "../nim/Said";
import { FileFilter, FileTree, FoundLines, SearchBox, SearchResults } from "./CodeFiles";
import { besideRoute, CASE_ON, codeRoute, go, REGEX_ON } from "./codeLinks";
import type { OpenFunction, Pane } from "./useEditorPanes";

const ROOT = [
  "aa-ce-root tw:group tw:flex tw:items-center tw:gap-0.5 tw:h-7 tw:pr-1 tw:rounded-md tw:hover:bg-paper-2",
  "tw:sticky tw:top-0 tw:z-1 tw:bg-paper",
].join(" ");
const ROOT_NAME = [
  "tw:flex tw:flex-1 tw:items-center tw:gap-1.5 tw:min-w-0 tw:h-full tw:py-0 tw:px-1 tw:border-0 tw:[background:none]",
  "tw:text-ink tw:[font:600_.82rem_var(--sans)] tw:text-left tw:cursor-pointer",
].join(" ");
const ROOT_TOOL = [
  "tw:grid tw:flex-none tw:place-items-center tw:w-6 tw:h-6 tw:p-0 tw:border-0 tw:rounded-md tw:[background:none]",
  "tw:text-muted tw:cursor-pointer tw:hover:bg-surface tw:hover:text-ink tw:opacity-0",
  "tw:group-hover:opacity-100 tw:group-focus-within:opacity-100",
].join(" ");
const ADD = [
  "aa-ce-add tw:flex tw:flex-none tw:items-center tw:w-full tw:py-1.5 tw:px-2.5 tw:border",
  "tw:border-line-2 tw:rounded-lg tw:bg-surface tw:text-ink tw:[font:.82rem_var(--sans)] tw:cursor-pointer",
  "tw:hover:border-accent",
].join(" ");
const NO_FILES_OPEN = "None of its files is open.";
const FOUND_IN = "tw:sticky tw:top-0 tw:z-1 tw:m-0 tw:py-1 tw:bg-paper tw:[font:600_.82rem_var(--sans)]";

interface SideProps {
  name: string;
  args: Record<string, string>;
  open: OpenFunction[];
}

interface RootProps extends SideProps {
  each: OpenFunction;
  shown: string | null;
  filter: string;
}

function RootLine({
  name,
  args,
  each,
  isOpen,
  onToggle,
}: Omit<RootProps, "open" | "shown" | "filter"> & RootLineProps) {
  const { of, page } = each;
  const isBesideReady = thingKind(of) !== "bucket" && (of !== name || Boolean(page?.handler_file));
  const { icon, label } = KIND_WORDS[thingKind(of)];
  const beside = () => go(besideRoute(name, args, of, of === name ? (page?.handler_file ?? "") : ""));
  return (
    <div class={ROOT}>
      <button type="button" class={ROOT_NAME} aria-expanded={isOpen} onClick={onToggle}>
        <Icon of={isOpen ? ChevronDown : ChevronRight} alone size={13} />
        <img src={`static/icons/${icon}.svg`} alt="" width={15} height={15} />
        <span
          class="tw:min-w-0 tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap"
          title={`${thingName(of)} · ${label}`}
        >
          {functionLabel(of)}
        </span>
        <span class="tw:shrink-[99] tw:min-w-0 tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap tw:text-muted tw:font-normal tw:text-[.72rem]">
          {label}
        </span>
      </button>
      {isBesideReady ? (
        <button
          type="button"
          class={ROOT_TOOL}
          aria-label={`Open ${functionLabel(of)} beside`}
          title="Open beside"
          onClick={beside}
        >
          <Icon of={Columns2} alone size={14} />
        </button>
      ) : null}
      {of === name ? null : (
        <button
          type="button"
          class={ROOT_TOOL}
          aria-label={`Close ${functionLabel(of)}`}
          title="Close it and its files"
          onClick={() => go(codeRoute(name, args, withoutFunction(name, args, of)))}
        >
          <Icon of={X} alone size={14} />
        </button>
      )}
    </div>
  );
}

interface RootLineProps {
  isOpen: boolean;
  onToggle: () => void;
}

function Root({ name, args, each, shown, filter }: Omit<RootProps, "open">) {
  const { of, page, error, marks } = each;
  const [isOpen, setOpen] = useState(true);
  const warned = useMemo(() => filesWarned(marks), [marks]);
  return (
    <section aria-label={`${thingName(of)}'s files`}>
      <RootLine name={name} args={args} each={each} isOpen={isOpen} onToggle={() => setOpen(!isOpen)} />
      {isOpen && error ? <SmallTrouble class={STATUS}>{error}</SmallTrouble> : null}
      {isOpen && !page && !error ? (
        <p class={`${QUIET} tw:my-1 tw:mx-2`}>
          {isFunctionThing(of) ? "Downloading its package…" : "Reading its definition…"}
        </p>
      ) : null}
      {isOpen && page && !page.files.length ? (
        <p class={B_NOTE}>{page.note ?? (isFunctionThing(of) ? "The package holds no files." : NO_FILES_OPEN)}</p>
      ) : null}
      {isOpen && page?.files.length ? (
        <FileTree name={name} of={of} args={args} page={page} shown={shown} warned={warned} filter={filter} />
      ) : null}
    </section>
  );
}

/** Every open function's files, and the way to open more. */
export function FilesPanel({ name, args, open, main, onAdd }: SideProps & { main: Pane; onAdd: () => void }) {
  const [filter, setFilter] = useState("");
  return (
    <>
      <button type="button" class={ADD} onClick={onAdd}>
        <Icon of={Plus} size={14} />
        Open something
        <kbd class="tw:ml-auto">Ctrl O</kbd>
      </button>
      {open.length ? <FileFilter filter={filter} onFilter={setFilter} /> : null}
      {open.map((each) => (
        <Root
          key={each.of}
          name={name}
          args={args}
          each={each}
          shown={each.of === main.of ? main.file : null}
          filter={filter}
        />
      ))}
    </>
  );
}

/** The lines found in a definition or the S3 files open, whose text is here in the page. */
function ThingResults({ name, args, each }: Omit<SideProps, "open"> & { each: OpenFunction }) {
  const { of, page, error } = each;
  const files = page?.files.map(({ path }) => path) ?? [];
  const isBucket = thingKind(of) === "bucket";
  const read = useS3Texts(isBucket ? files.map((file) => uriOf(of, file)) : []);
  const reads = files.map((file) => ({ file, ...read(uriOf(of, file)) }));
  const texts = isBucket
    ? reads.map(({ file, text }) => ({ file, text: text?.text ?? "" }))
    : [{ file: page?.file ?? "", text: page?.source ?? "" }];
  const isReady = isBucket ? reads.every(({ text, error: refusal }) => text || refusal) : page !== null;
  const options = { isRegex: args.regex === REGEX_ON, matchCase: args.case === CASE_ON };
  const found = isReady ? searchTexts(texts, args.q ?? "", options) : null;
  const refused = isBucket ? (reads.find(({ error: refusal }) => refusal)?.error ?? "") : error;
  return <FoundLines name={name} of={of} args={args} page={found} error={refused} />;
}

/** A search across everything open, its lines under each one's name. */
export function SearchPanel({ name, args, open }: SideProps) {
  const others = open.length - 1;
  return (
    <>
      <SearchBox name={name} args={args} />
      {args.q ? null : (
        <p class={`${QUIET} tw:m-0 tw:px-1`}>
          {others
            ? `Searches the ${open.length} things open: functions' own files and not their libraries.`
            : "Searches its own files, not its libraries. Open something else to search both at once."}
        </p>
      )}
      {args.q
        ? open.map((each) => (
            <div key={each.of}>
              {others ? <h3 class={FOUND_IN}>{functionLabel(each.of)}</h3> : null}
              {isFunctionThing(each.of) ? (
                <SearchResults name={name} of={each.of} args={args} />
              ) : (
                <ThingResults name={name} args={args} each={each} />
              )}
            </div>
          ))
        : null}
    </>
  );
}
