/**
 * The Search tab of a knowledge base's page: ask it a question and see the passages it finds, the same question under
 * several search settings, or a list of test questions checked at once (lib/kbSearch.ts). The address holds what was
 * asked, so a link or a reload asks it again; nothing is sent while typing. Only Bedrock's Retrieve runs: no model
 * writes an answer here (the Chat page does that).
 */

import { Search } from "lucide-preact";
import { useState } from "preact/hooks";
import type { KbListing, ListedSource } from "../../api/kbList";
import type { KbCheckPage, KbComparePage, KbSearchPage } from "../../api/kbSearch";
import type { Service } from "../../api/types";
import { ActionsContext } from "../../blocks/actions";
import { listAddress } from "../../lib/kbList";
import { BEDROCK_KB, kbPage } from "../../lib/kbPages";
import {
  askAddress,
  askOf,
  askOptions,
  modeOf,
  PASSAGE_COUNTS,
  SEARCH_MODES,
  SEARCH_TAB,
  SEARCH_TYPES,
  type SearchAsk,
  type SearchMode,
  sourcesOf,
  whyNotYet,
} from "../../lib/kbSearch";
import { Icon } from "../Icon";
import { OV, OV_PANEL, QUIET, RUN, SEG } from "../look";
import { Trouble } from "../nim/Said";
import { Waiting } from "../scenes/Scene";
import { useRead } from "../useRead";
import { kbActions } from "./kbActions";
import { QuestionsChecked, SearchCompared, SearchFound } from "./SearchResults";

const FORM = `aa-kbs-form ${OV_PANEL} tw:flex tw:flex-col tw:gap-3 tw:my-4`;
const FIELD = [
  "tw:w-full tw:py-2 tw:px-3 tw:border tw:border-line-2 tw:rounded-[10px] tw:bg-surface tw:text-ink",
  "tw:font-sans tw:text-[.95rem] tw:leading-[1.5]",
].join(" ");
const OPTION = [
  "aa-kbs-option tw:flex tw:items-center tw:gap-1.5 tw:text-muted tw:text-[.84rem]",
  "tw:[&_select]:py-1 tw:[&_select]:px-2 tw:[&_select]:border tw:[&_select]:border-line-2 tw:[&_select]:rounded-lg",
  "tw:[&_select]:bg-surface tw:[&_select]:text-ink tw:[&_select]:text-[.84rem]",
  "tw:[&_input[type=text]]:w-56 tw:[&_input[type=text]]:py-1 tw:[&_input[type=text]]:px-2",
  "tw:[&_input[type=text]]:border tw:[&_input[type=text]]:border-line-2 tw:[&_input[type=text]]:rounded-lg",
  "tw:[&_input[type=text]]:bg-surface tw:[&_input[type=text]]:text-ink",
].join(" ");
const WAITING_WORDS: Record<SearchMode, string> = {
  search: "Searching its passages…",
  compare: "Searching by meaning, and by meaning with keywords…",
  questions: "Asking each test question…",
};
const CASE_LINES = 5;
const CASES_EXAMPLE = "How long do refunds take? | refund-policy.pdf\nCan I change my address? | account.md";

type Change = (changed: Partial<SearchAsk>) => void;

function Options({ ask, sources, onChange }: { ask: SearchAsk; sources: ListedSource[]; onChange: Change }) {
  const isCompare = ask.mode === "compare";
  return (
    <>
      {isCompare ? null : (
        <>
          <label class={OPTION}>
            Passages
            <select value={ask.n || PASSAGE_COUNTS[0]} onChange={(event) => onChange({ n: event.currentTarget.value })}>
              {PASSAGE_COUNTS.map((count) => (
                <option key={count} value={count}>
                  {count}
                </option>
              ))}
            </select>
          </label>
          <label class={OPTION}>
            Search
            <select value={ask.type} onChange={(event) => onChange({ type: event.currentTarget.value })}>
              {SEARCH_TYPES.map((type) => (
                <option key={type.value} value={type.value}>
                  {type.label}
                </option>
              ))}
            </select>
          </label>
        </>
      )}
      {sources.length > 1 || ask.source ? (
        <label class={OPTION}>
          Data source
          <select value={ask.source} onChange={(event) => onChange({ source: event.currentTarget.value })}>
            <option value="">All of them</option>
            {sources.map((source) => (
              <option key={source.id} value={source.name}>
                {source.name}
              </option>
            ))}
            {ask.source && !sources.some((source) => source.name === ask.source) ? (
              <option value={ask.source}>{ask.source}</option>
            ) : null}
          </select>
        </label>
      ) : null}
      <label class={OPTION} title="Only files whose metadata matches; ; between conditions">
        Metadata
        <input
          type="text"
          value={ask.where}
          placeholder="team = billing; year >= 2024"
          onInput={(event) => onChange({ where: event.currentTarget.value })}
        />
      </label>
      {ask.mode === "search" ? (
        <label class={OPTION} title="A reranking model orders the passages again: slower, and it costs a little more">
          <input
            type="checkbox"
            checked={ask.rerank !== ""}
            onChange={(event) => onChange({ rerank: event.currentTarget.checked ? "True" : "" })}
          />
          Rerank
        </label>
      ) : null}
    </>
  );
}

function Question({ ask, onChange }: { ask: SearchAsk; onChange: Change }) {
  if (ask.mode === "questions") {
    return (
      <textarea
        class={`${FIELD} tw:font-mono tw:[&]:text-[.86rem]`}
        aria-label="Test questions, a line each: the question, then |, then the file that should answer it"
        rows={CASE_LINES}
        placeholder={CASES_EXAMPLE}
        value={ask.cases}
        onInput={(event) => onChange({ cases: event.currentTarget.value })}
      />
    );
  }
  return (
    <input
      type="text"
      class={FIELD}
      aria-label="Question to search for"
      placeholder="How long do refunds take?"
      value={ask.question}
      onInput={(event) => onChange({ question: event.currentTarget.value })}
    />
  );
}

interface ResultsProps {
  service: Service;
  name: string;
  mode: SearchMode;
  address: string;
  /** How many times the same question was sent again: each reads it afresh. */
  asks: number;
}

/** What the address asks, answered: the passages, the comparison or the test questions. */
function Results({ service, name, mode, address, asks }: ResultsProps) {
  const read = useRead<KbSearchPage | KbComparePage | KbCheckPage>(asks ? `${address}&again=${asks}` : address);
  return (
    <ActionsContext.Provider value={kbActions(name, service)}>
      <div class={`${OV} aa-kbs-results`}>
        {read.error ? <Trouble>{read.error}</Trouble> : null}
        {read.reading ? <Waiting service={BEDROCK_KB}>{WAITING_WORDS[mode]}</Waiting> : null}
        {read.data && mode === "search" ? <SearchFound page={read.data as KbSearchPage} kb={name} /> : null}
        {read.data && mode === "compare" ? <SearchCompared page={read.data as KbComparePage} kb={name} /> : null}
        {read.data && mode === "questions" ? <QuestionsChecked page={read.data as KbCheckPage} kb={name} /> : null}
      </div>
    </ActionsContext.Provider>
  );
}

/** Asks what's typed: the address takes it, and the results under it answer what the address holds. */
export function SearchTab({ service, name, args }: { service: Service; name: string; args: Record<string, string> }) {
  const [ask, setAsk] = useState(() => askOf(args));
  const [problem, setProblem] = useState("");
  const [asks, setAsks] = useState(0);
  const listed = useRead<KbListing>(listAddress("details"));
  const change: Change = (changed) => {
    setAsk({ ...ask, ...changed });
    setProblem("");
  };

  const send = () => {
    const why = whyNotYet(ask);
    setProblem(why);
    if (why) return;
    const target = kbPage(name, SEARCH_TAB, askOptions(ask));
    if (target === location.hash) setAsks(asks + 1);
    else location.hash = target;
  };

  const mode = modeOf(ask.mode);
  const asked = askOf(args);
  const address = asked.mode === ask.mode ? askAddress(name, asked) : null;
  return (
    <>
      <form
        class={FORM}
        onSubmit={(event) => {
          event.preventDefault();
          send();
        }}
      >
        <div class="tw:flex tw:flex-wrap tw:items-center tw:gap-3">
          <fieldset class={SEG} aria-label="What to try">
            {SEARCH_MODES.map((each) => (
              <button
                key={each.key}
                type="button"
                class={each.key === ask.mode ? "aa-on" : ""}
                aria-pressed={each.key === ask.mode}
                onClick={() => change({ mode: each.key })}
              >
                {each.label}
              </button>
            ))}
          </fieldset>
          <span class={QUIET}>{mode.about}</span>
        </div>
        <Question ask={ask} onChange={change} />
        <div class="tw:flex tw:flex-wrap tw:items-center tw:gap-[8px_16px]">
          <Options ask={ask} sources={sourcesOf(listed.data?.kbs ?? [], name)} onChange={change} />
          <button type="submit" class={`${RUN} tw:ml-auto`}>
            <Icon of={Search} />
            {mode.go}
          </button>
        </div>
        {problem ? (
          <p class="aa-kbs-problem tw:m-0 tw:text-bad tw:text-[.86rem]" role="alert">
            {problem}
          </p>
        ) : null}
      </form>
      {address ? <Results name={name} mode={asked.mode} address={address} asks={asks} service={service} /> : null}
    </>
  );
}
