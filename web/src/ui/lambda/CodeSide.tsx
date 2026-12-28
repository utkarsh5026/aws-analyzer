/**
 * The editor's side: the files of every function open, a tree each under its name, and a search across all of their
 * code. A function's line folds its files, opens its handler beside the file in front, and closes it (a function page's own
 * stays). "Add a function" opens the box that finds another.
 */

import { ArrowUpRight, ChevronDown, ChevronRight, Columns2, Plus, X } from "lucide-preact";
import { useMemo, useState } from "preact/hooks";
import { filesWarned } from "../../lib/codeEditor";
import { functionLabel, functionsOpen, NO_FUNCTION, withoutFunction } from "../../lib/codeWorkspace";
import { functionPage } from "../../lib/pages";
import { openInNewTab } from "../../state";
import { Icon } from "../Icon";
import { B_NOTE, QUIET, STATUS } from "../look";
import { SmallTrouble } from "../nim/Said";
import { FileFilter, FileTree, SearchBox, SearchResults } from "./CodeFiles";
import { besideRoute, codeRoute, go } from "./codeLinks";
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
  const isBesideReady = of !== name || Boolean(page?.handler_file);
  const beside = () => go(besideRoute(name, args, of, of === name ? (page?.handler_file ?? "") : ""));
  return (
    <div class={ROOT}>
      <button type="button" class={ROOT_NAME} aria-expanded={isOpen} onClick={onToggle}>
        <Icon of={isOpen ? ChevronDown : ChevronRight} alone size={13} />
        <img src="static/icons/lambda.svg" alt="" width={15} height={15} />
        <span class="tw:min-w-0 tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap" title={of}>
          {functionLabel(of)}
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
      {name === NO_FUNCTION ? (
        <button
          type="button"
          class={ROOT_TOOL}
          aria-label={`Open ${functionLabel(of)}'s page`}
          title="Open its page in another tab"
          onClick={() => openInNewTab(functionPage(of))}
        >
          <Icon of={ArrowUpRight} alone size={14} />
        </button>
      ) : null}
      {of === name ? null : (
        <button
          type="button"
          class={ROOT_TOOL}
          aria-label={`Close ${functionLabel(of)}`}
          title="Close this function"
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
    <section aria-label={`${of}'s files`}>
      <RootLine name={name} args={args} each={each} isOpen={isOpen} onToggle={() => setOpen(!isOpen)} />
      {isOpen && error ? <SmallTrouble class={STATUS}>{error}</SmallTrouble> : null}
      {isOpen && !page && !error ? <p class={`${QUIET} tw:my-1 tw:mx-2`}>Downloading its package…</p> : null}
      {isOpen && page && !page.files.length ? <p class={B_NOTE}>{page.note ?? "The package holds no files."}</p> : null}
      {isOpen && page?.files.length ? (
        <FileTree name={name} of={of} args={args} page={page} shown={shown} warned={warned} filter={filter} />
      ) : null}
    </section>
  );
}

/** Every open function's files, and the way to open another function. */
export function FilesPanel({ name, args, open, main, onAdd }: SideProps & { main: Pane; onAdd: () => void }) {
  const [filter, setFilter] = useState("");
  return (
    <>
      <button type="button" class={ADD} onClick={onAdd}>
        <Icon of={Plus} size={14} />
        Add a function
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

/** A search across the code of every function open, its lines under each function's name. */
export function SearchPanel({ name, args }: Omit<SideProps, "open">) {
  const functions = functionsOpen(name, args);
  const others = functions.length - 1;
  return (
    <>
      <SearchBox name={name} args={args} />
      {args.q ? null : (
        <p class={`${QUIET} tw:m-0 tw:px-1`}>
          {others
            ? `Searches the ${functions.length} functions open, their own files and not their libraries.`
            : "Searches its own files, not its libraries. Add a function to search several at once."}
        </p>
      )}
      {args.q
        ? functions.map((of) => (
            <div key={of}>
              {others ? <h3 class={FOUND_IN}>{functionLabel(of)}</h3> : null}
              <SearchResults name={name} of={of} args={args} />
            </div>
          ))
        : null}
    </>
  );
}
