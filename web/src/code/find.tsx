/**
 * Ctrl F in the code: a small box over the file's top right corner, in place of CodeMirror's own bar, so the code
 * doesn't move down when it opens. It shows the first match while the words are typed, says which it is and of how many,
 * and goes to the next and the one before (Enter, Shift Enter). Case, whole words and patterns are the three buttons in
 * the box (Alt C, Alt W, Alt R). CodeMirror's search does the finding; `foundMatches` is what it found, for the box and
 * for the minimap.
 */

import {
  closeSearchPanel,
  findNext,
  findPrevious,
  getSearchQuery,
  SearchQuery,
  search,
  searchPanelOpen,
  setSearchQuery,
} from "@codemirror/search";
import { EditorSelection, type EditorState, type Extension, StateField } from "@codemirror/state";
import { EditorView, type Panel, runScopeHandlers, type ViewUpdate } from "@codemirror/view";
import { ArrowDown, ArrowUp, CaseSensitive, type LucideIcon, Regex, Search, WholeWord, X } from "lucide-preact";
import { render } from "preact";
import { countWords, firstFrom, type Match, MOST_MATCHES, matchAt } from "../lib/findCount";
import { Icon } from "../ui/Icon";

const BOX = [
  "aa-find tw:flex tw:items-center tw:gap-0.5 tw:w-[420px] tw:max-w-full tw:p-1.5 tw:border tw:border-line-2",
  "tw:rounded-xl tw:bg-surface tw:text-ink tw:[font:.82rem_var(--sans)]",
  "tw:[box-shadow:0_10px_30px_rgb(0_0_0_/_18%)] tw:motion-safe:[animation:aa-tip-in_.14s_ease-out]",
].join(" ");
const FIELD = [
  "aa-find-field tw:flex tw:flex-1 tw:items-center tw:gap-0.5 tw:min-w-0 tw:h-8 tw:pl-2 tw:pr-1 tw:border",
  "tw:border-line-2 tw:rounded-lg tw:bg-paper tw:focus-within:border-accent",
  "tw:focus-within:[box-shadow:0_0_0_1px_var(--accent)]",
].join(" ");
const WORDS = [
  "tw:flex-1 tw:min-w-0 tw:h-full tw:py-0 tw:px-1.5 tw:border-0 tw:[background:none] tw:text-ink",
  "tw:[outline:none]! tw:[font:.82rem_var(--mono)]",
].join(" ");
const TOGGLE = [
  "tw:grid tw:flex-none tw:place-items-center tw:w-6 tw:h-6 tw:p-0 tw:border-0 tw:rounded-md tw:[background:none]",
  "tw:text-muted tw:cursor-pointer tw:hover:bg-paper-2 tw:hover:text-ink tw:aria-pressed:bg-accent-soft",
  "tw:aria-pressed:text-accent-deep",
].join(" ");
const STEP = [
  "tw:grid tw:flex-none tw:place-items-center tw:w-7 tw:h-7 tw:p-0 tw:border-0 tw:rounded-md tw:[background:none]",
  "tw:text-ink tw:cursor-pointer tw:hover:bg-paper-2 tw:disabled:opacity-35 tw:disabled:cursor-default",
].join(" ");
const COUNT = "aa-find-count tw:flex-none tw:min-w-[88px] tw:px-1.5 tw:text-center tw:text-[.76rem]";
const COUNT_FOUND = `${COUNT} tw:text-muted`;
const COUNT_NONE = `${COUNT} aa-none tw:text-bad`;
const PANEL_PLACE = 80;

function matchesOf(state: EditorState): Match[] {
  const query = getSearchQuery(state);
  if (!searchPanelOpen(state) || !query.valid) return [];
  const cursor = query.getCursor(state);
  const matches: Match[] = [];
  for (let step = cursor.next(); !step.done && matches.length < MOST_MATCHES; step = cursor.next()) {
    matches.push({ from: step.value.from, to: step.value.to });
  }
  return matches;
}

const found = StateField.define<Match[]>({
  create: () => [],
  update: (matches, transaction) => {
    const { state, startState } = transaction;
    const isAsked = transaction.effects.some((effect) => effect.is(setSearchQuery));
    const isTurned = searchPanelOpen(state) !== searchPanelOpen(startState);
    return isAsked || isTurned || transaction.docChanged ? matchesOf(state) : matches;
  },
});

/** Every match of the find box's words in the file, first to last; none while the box is shut. */
export function foundMatches(state: EditorState): Match[] {
  return state.field(found, false) ?? [];
}

type Option = "caseSensitive" | "wholeWord" | "regexp";

interface OptionButton {
  option: Option;
  label: string;
  key: string;
  icon: LucideIcon;
}

const OPTIONS: OptionButton[] = [
  { option: "caseSensitive", label: "Match case", key: "c", icon: CaseSensitive },
  { option: "wholeWord", label: "Whole words", key: "w", icon: WholeWord },
  { option: "regexp", label: "Pattern (regular expression)", key: "r", icon: Regex },
];

interface FindBoxProps {
  query: SearchQuery;
  count: string;
  hasMatches: boolean;
  onAsk: (change: Partial<Record<Option, boolean>> & { search?: string }) => void;
  onNext: () => void;
  onPrevious: () => void;
  onClose: () => void;
}

function FindBox({ query, count, hasMatches, onAsk, onNext, onPrevious, onClose }: FindBoxProps) {
  const isMissing = query.search !== "" && !hasMatches;
  return (
    <search class={BOX} aria-label="Find in this file">
      <div class={FIELD}>
        <Icon of={Search} alone size={14} />
        <input
          class={WORDS}
          main-field="true"
          placeholder="Find in this file"
          aria-label="Words to find"
          aria-invalid={isMissing}
          spellcheck={false}
          autocomplete="off"
          value={query.search}
          onInput={(event) => onAsk({ search: event.currentTarget.value })}
        />
        {OPTIONS.map(({ option, label, key, icon }) => (
          <button
            key={option}
            type="button"
            class={TOGGLE}
            aria-label={label}
            title={`${label} (Alt ${key.toUpperCase()})`}
            aria-pressed={query[option]}
            onClick={() => onAsk({ [option]: !query[option] })}
          >
            <Icon of={icon} alone size={15} />
          </button>
        ))}
      </div>
      <span class={isMissing ? COUNT_NONE : COUNT_FOUND} role="status">
        {count}
      </span>
      <button
        type="button"
        class={STEP}
        aria-label="Previous match"
        title="Previous (Shift Enter)"
        disabled={!hasMatches}
        onClick={onPrevious}
      >
        <Icon of={ArrowUp} alone size={16} />
      </button>
      <button
        type="button"
        class={STEP}
        aria-label="Next match"
        title="Next (Enter)"
        disabled={!hasMatches}
        onClick={onNext}
      >
        <Icon of={ArrowDown} alone size={16} />
      </button>
      <button type="button" class={STEP} aria-label="Close find" title="Close (Esc)" onClick={onClose}>
        <Icon of={X} alone size={16} />
      </button>
    </search>
  );
}

/** The box as a CodeMirror panel: drawn anew when the words, what's found or the selection change. */
class FindPanel implements Panel {
  readonly dom = document.createElement("div");
  readonly top = true;
  readonly pos = PANEL_PLACE;
  /** Where the reader was when the box opened: typing looks on from there, not from the last match shown. */
  readonly startedAt: number;

  constructor(readonly view: EditorView) {
    this.startedAt = view.state.selection.main.from;
    this.dom.addEventListener("keydown", (event) => this.keyDown(event));
    this.draw();
  }

  mount() {
    this.dom.querySelector("input")?.select();
  }

  update(update: ViewUpdate) {
    const isFoundAnew = foundMatches(update.state) !== foundMatches(update.startState);
    const isAsked = !getSearchQuery(update.state).eq(getSearchQuery(update.startState));
    if (isFoundAnew || isAsked || update.selectionSet) this.draw();
  }

  destroy() {
    render(null, this.dom);
  }

  draw() {
    const { state } = this.view;
    const query = getSearchQuery(state);
    const matches = foundMatches(state);
    const finding = { words: query.search, isPattern: query.regexp, isReadable: query.valid };
    render(
      <FindBox
        query={query}
        count={countWords(finding, matches, matchAt(matches, state.selection.main))}
        hasMatches={matches.length > 0}
        onAsk={(change) => this.ask(change)}
        onNext={() => findNext(this.view)}
        onPrevious={() => findPrevious(this.view)}
        onClose={() => closeSearchPanel(this.view)}
      />,
      this.dom,
    );
  }

  /** Searches for something else, and shows its first match. */
  ask(change: Partial<Record<Option, boolean>> & { search?: string }) {
    const { search: words, caseSensitive, wholeWord, regexp } = getSearchQuery(this.view.state);
    const query = new SearchQuery({ search: words, caseSensitive, wholeWord, regexp, literal: true, ...change });
    this.view.dispatch({ effects: setSearchQuery.of(query) });
    const first = firstFrom(foundMatches(this.view.state), this.startedAt);
    if (!first) return;
    this.view.dispatch({
      selection: EditorSelection.range(first.from, first.to),
      effects: EditorView.scrollIntoView(first.from, { y: "center" }),
    });
  }

  keyDown(event: KeyboardEvent) {
    const option = event.altKey ? OPTIONS.find(({ key }) => event.code === `Key${key.toUpperCase()}`) : undefined;
    const isInWords = event.target instanceof HTMLInputElement;
    if (option) this.ask({ [option.option]: !getSearchQuery(this.view.state)[option.option] });
    else if (event.key === "Enter" && isInWords) (event.shiftKey ? findPrevious : findNext)(this.view);
    else if (!runScopeHandlers(this.view, event, "search-panel")) return;
    event.preventDefault();
  }
}

const FIND_THEME = EditorView.theme({
  ".cm-panels.cm-panels-top": {
    position: "absolute",
    left: "auto",
    right: "calc(var(--aa-cm-map, 0px) + 14px)",
    maxWidth: "calc(100% - var(--aa-cm-map, 0px) - 28px)",
    marginTop: "8px",
    border: "0",
    backgroundColor: "transparent",
    color: "var(--ink)",
  },
  ".cm-searchMatch": {
    backgroundColor: "color-mix(in srgb, var(--code-found) 60%, transparent)",
    borderRadius: "2px",
  },
  ".cm-searchMatch.cm-searchMatch-selected": {
    backgroundColor: "var(--code-found)",
    outline: "1.5px solid var(--accent)",
  },
});

/** The find box and what draws its matches. */
export function findInFile(): Extension {
  return [search({ top: true, literal: true, createPanel: (view) => new FindPanel(view) }), found, FIND_THEME];
}
