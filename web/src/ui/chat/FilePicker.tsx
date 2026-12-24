/**
 * Which of a knowledge base's files the questions look in, picked in the question box: all of them, or only the ones
 * ticked. Its files are listed the first time it opens (a big knowledge base takes a moment), searched by name, folder
 * or path, and a file past the list's end can be ticked by its whole s3:// path. Enter ticks the first match.
 */

import { ChevronDown, Files, RefreshCw } from "lucide-preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { type FileChoices, readFiles } from "../../api/chat";
import { filesText } from "../../lib/chat";
import { type Choice, fileChoices, rankFiles, withFile } from "../../lib/choices";
import { Icon } from "../Icon";
import { GHOST } from "../look";
import { BOX_BUTTON, Popup } from "./Popup";

const BUTTON = [
  `aa-chat-files ${BOX_BUTTON} tw:min-w-0 tw:max-w-[210px]`,
  "tw:[&.aa-only]:bg-accent-soft tw:[&.aa-only]:text-accent-deep tw:[&.aa-only]:font-medium",
  "tw:[&.aa-only:hover:not(:disabled)]:bg-accent-soft",
].join(" ");
const BOX = "aa-chat-files-pop tw:left-0 tw:flex tw:flex-col tw:w-[400px] tw:max-w-[calc(100vw_-_32px)]";
const SEARCH = [
  "tw:m-2 tw:py-[7px] tw:px-2.5 tw:border tw:border-line-2 tw:rounded-[7px] tw:bg-paper tw:text-ink",
  "tw:text-[.88rem] tw:[.aa-chat_&:focus-visible]:[outline:none] tw:[.aa-chat_&:focus-visible]:border-accent",
].join(" ");
const LIST = [
  "tw:m-0 tw:pt-0 tw:px-1.5 tw:pb-1.5 tw:overflow-y-auto tw:list-none",
  "tw:[overscroll-behavior:contain] tw:[scrollbar-width:thin] tw:[scrollbar-color:var(--line-2)_transparent]",
].join(" ");
const LINE = [
  "aa-chat-file tw:flex tw:items-start tw:gap-2.5 tw:py-[7px] tw:px-2 tw:rounded-[7px] tw:cursor-pointer",
  "tw:hover:bg-paper-2 tw:[&_input]:mt-[3px] tw:[&_input]:accent-accent tw:[&_input]:flex-none",
].join(" ");
const PARTIAL = "tw:flex-none tw:px-1.5 tw:rounded-[9px] tw:bg-warn-soft tw:text-[.7rem] tw:font-medium";
const SAID = "tw:m-0 tw:px-3.5 tw:py-2 tw:text-muted tw:text-[.8rem] tw:leading-[1.45]";
const FOOT = "tw:flex tw:items-center tw:gap-2 tw:py-1.5 tw:pl-3.5 tw:pr-2 tw:border-t tw:border-t-line";
/** Under the box of an empty chat, the list is no taller than what's left of the window. */
const LIST_ABOVE = "tw:max-h-[288px]";
const LIST_BELOW = "tw:max-h-[max(150px,min(288px,calc(100vh_-_600px)))]";
/** Lines drawn at once: past these, typing finds the rest. */
const LINES_MOST = 200;

function FileLine({ choice, isPicked, onToggle }: { choice: Choice; isPicked: boolean; onToggle: () => void }) {
  return (
    <li>
      <label class={LINE} title={choice.id}>
        <input type="checkbox" checked={isPicked} onChange={onToggle} />
        <span class="tw:flex tw:flex-col tw:min-w-0 tw:flex-1">
          <span class="tw:flex tw:items-center tw:gap-1.5 tw:min-w-0 tw:text-[.9rem] tw:text-ink">
            <span class="tw:truncate">{choice.name}</span>
            {choice.note ? <span class={PARTIAL}>{choice.note}</span> : null}
          </span>
          {choice.about ? <span class="tw:truncate tw:text-muted tw:text-[.76rem]">{choice.about}</span> : null}
        </span>
      </label>
    </li>
  );
}

interface ListProps {
  /** Null while they're read. */
  read: FileChoices | null;
  problem: string;
  picked: string[];
  opensUp: boolean;
  onPick: (files: string[]) => void;
  /** Called as the box opens, to list the files the first time. */
  onOpen: () => void;
  onRefresh: () => void;
}

function whatsShown(shown: number, all: number, query: string): string {
  if (shown > LINES_MOST) return `The first ${LINES_MOST} of ${shown.toLocaleString("en-US")}: type to find another`;
  const total = `${all.toLocaleString("en-US")} ${all === 1 ? "file" : "files"}`;
  return query.trim() ? `${shown.toLocaleString("en-US")} of ${total}` : total;
}

/** What the box holds: the search, the files to tick, what the list leaves out, and All files. */
function FileList({ read, problem, picked, opensUp, onPick, onOpen, onRefresh }: ListProps) {
  const [query, setQuery] = useState("");
  const search = useRef<HTMLInputElement>(null);
  useEffect(() => {
    search.current?.focus({ preventScroll: true });
    onOpen();
  }, []);
  const all = fileChoices(read?.files ?? [], picked);
  const shown = rankFiles(all, query);
  const isReading = !read && !problem;
  const toggle = (choice: Choice | undefined) => {
    if (choice) onPick(withFile(picked, choice.id));
  };
  return (
    <>
      <input
        ref={search}
        class={SEARCH}
        type="text"
        aria-label="Search the files by name, folder or s3:// path"
        placeholder="Search files, or paste an s3:// path…"
        value={query}
        onInput={(event) => setQuery(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key !== "Enter") return;
          event.preventDefault();
          if (query.trim()) toggle(shown[0]);
        }}
      />
      {problem ? <p class={SAID}>{problem} You can still paste a file's whole s3:// path above.</p> : null}
      {isReading ? <p class={SAID}>Listing the files…</p> : null}
      {shown.length ? (
        <ul class={`${LIST} ${opensUp ? LIST_ABOVE : LIST_BELOW}`} aria-label="Files">
          {shown.slice(0, LINES_MOST).map((choice) => (
            <FileLine
              key={choice.id}
              choice={choice}
              isPicked={picked.includes(choice.id)}
              onToggle={() => toggle(choice)}
            />
          ))}
        </ul>
      ) : null}
      {read && !shown.length ? (
        <p class={SAID}>
          {query.trim() ? `No file matches “${query.trim()}”.` : "No file is indexed yet: sync it first."}
        </p>
      ) : null}
      {read?.note ? <p class={SAID}>{read.note}.</p> : null}
      <div class={FOOT}>
        <span class="tw:flex-1 tw:text-muted tw:text-[.76rem]">
          {picked.length ? `Questions look only in ${filesText(picked)}` : whatsShown(shown.length, all.length, query)}
        </span>
        {picked.length ? (
          <button type="button" class={GHOST} onClick={() => onPick([])}>
            All files
          </button>
        ) : null}
        <button type="button" class={GHOST} aria-label="List the files again" disabled={isReading} onClick={onRefresh}>
          <Icon of={RefreshCw} alone size={13} />
        </button>
      </div>
    </>
  );
}

interface FilePickerProps {
  kb: string;
  /** The files picked, by s3:// path; none for all of them. */
  picked: string[];
  opensUp: boolean;
  onPick: (files: string[]) => void;
}

/** Keyed by its knowledge base, so another one's files are listed anew. */
export function FilePicker({ kb, picked, opensUp, onPick }: FilePickerProps) {
  const [read, setRead] = useState<FileChoices | null>(null);
  const [problem, setProblem] = useState("");
  const list = (refresh: boolean) => {
    setRead(null);
    setProblem("");
    readFiles(kb, refresh)
      .then(setRead)
      .catch((error: Error) => setProblem(error.message));
  };
  const face = filesText(picked);
  return (
    <Popup
      label={`Files: ${face}`}
      hint={picked.length ? picked.join("\n") : "Which of its files the questions look in"}
      title="Files to look in"
      buttonClass={`${BUTTON}${picked.length ? " aa-only" : ""}`}
      boxClass={`${BOX} ${opensUp ? "tw:bottom-[calc(100%_+_18px)]" : "tw:top-[calc(100%_+_18px)]"}`}
      face={
        <>
          <Icon of={Files} alone size={15} />
          <span class="tw:truncate">{face}</span>
          <ChevronDown size={14} class="tw:flex-none tw:text-muted" aria-hidden="true" />
        </>
      }
    >
      {() => (
        <FileList
          read={read}
          problem={problem}
          picked={picked}
          opensUp={opensUp}
          onPick={onPick}
          onOpen={() => {
            if (!read) list(false);
          }}
          onRefresh={() => list(true)}
        />
      )}
    </Popup>
  );
}
