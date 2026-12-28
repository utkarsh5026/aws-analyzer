/**
 * S3's search in plain English: in the search box, "Describe it" takes a sentence ("big csv files nobody has touched
 * in a month") and the agent's model writes the search it means, which runs like one that was typed. The box keeps the
 * sentence: the chips under it say the search in words, and the line below how the vague words were read and what a
 * search can't do of it. Only the sentence is sent to the model, never a file's name; what a search can't do can be
 * handed to the agent, which reads file names, so only with a click.
 */

import { useEffect, useRef, useState } from "preact/hooks";
import { ApiError } from "../../api/client";
import { type DescribedSearch, describeSearch } from "../../api/s3describe";
import { AGENT_PAGE } from "../../lib/agent";
import { EXAMPLES, rankingRoute } from "../../lib/describe";
import { askAgent } from "../../state";
import { SPIN, SR } from "../look";

const NO_MODEL = 409;
const WORDS_MOST = 500;

const LINK = [
  "aa-s3-describe-link tw:p-0 tw:border-0 tw:[background:none] tw:text-accent tw:text-left tw:cursor-pointer",
  "tw:no-underline tw:hover:underline",
].join(" ");
const TRIES = [
  "aa-s3-describe-tries tw:flex tw:flex-wrap tw:items-baseline tw:gap-x-4.5 tw:gap-y-1 tw:mb-2.5 tw:text-muted",
  "tw:text-[.84rem]",
].join(" ");
const NOTE = [
  "aa-s3-described tw:flex tw:flex-wrap tw:items-baseline tw:gap-x-3.5 tw:gap-y-0.5 tw:mt-0 tw:mx-0 tw:mb-2.5",
  "tw:py-2 tw:px-3 tw:rounded-lg tw:bg-paper-2 tw:text-ink tw:text-[.84rem]",
].join(" ");
const WAITING =
  "aa-s3-describing tw:flex tw:items-center tw:gap-2 tw:mt-0 tw:mx-0 tw:mb-2.5 tw:text-muted tw:text-[.84rem]";
const INPUT = "aa-s3-words tw:[.aa-s3-find_&]:[font:.88rem_var(--sans)]";
const KEY = [
  "aa-s3-enter tw:flex-none tw:py-[1px] tw:px-1.5 tw:border tw:border-line-2 tw:rounded-sm tw:text-muted",
  "tw:text-[.7rem]",
].join(" ");
export const DESCRIBE_BUTTON = [
  "aa-s3-describe tw:inline-flex tw:flex-none tw:items-center tw:h-6 tw:px-2 tw:border-0 tw:rounded-md",
  "tw:[background:none] tw:text-muted tw:text-[.8rem] tw:whitespace-nowrap tw:cursor-pointer tw:hover:text-ink",
  "tw:hover:bg-paper-2 tw:[&.aa-pressed]:text-accent tw:[&.aa-pressed]:bg-accent-soft",
].join(" ");

interface Failure {
  words: string;
  needsModel: boolean;
}

/** What was asked, with the search that came of it. */
interface Described {
  asked: string;
  search: DescribedSearch;
}

export interface Describing {
  /** The box takes a sentence rather than a search. */
  isOn: boolean;
  words: string;
  isWriting: boolean;
  described: Described | null;
  failure: Failure | null;
  setWords: (words: string) => void;
  open: () => void;
  close: () => void;
  ask: (words: string) => void;
}

/**
 * The sentence being written and what came of it. `onSearch` gets each search written, null when none
 * could be, so the last sentence's never stays under a new one; `place` is the folder on screen, and moving to another
 * starts over.
 */
export function useDescribing(place: string, onSearch: (search: DescribedSearch | null) => void): Describing {
  const [isOn, setOn] = useState(false);
  const [words, setWords] = useState("");
  const [isWriting, setWriting] = useState(false);
  const [described, setDescribed] = useState<Described | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const asking = useRef(0);

  const startOver = (stillOn: boolean) => {
    asking.current += 1;
    setOn(stillOn);
    setWriting(false);
    setDescribed(null);
    setFailure(null);
  };
  useEffect(() => {
    startOver(false);
    setWords("");
  }, [place]);

  const ask = (sentence: string) => {
    const asked = sentence.trim();
    if (!asked) return;
    startOver(true);
    const mine = asking.current;
    setWords(asked);
    setWriting(true);
    describeSearch(asked)
      .then((search) => {
        if (asking.current !== mine) return;
        setDescribed({ asked, search });
        onSearch(search);
      })
      .catch((error: Error) => {
        if (asking.current !== mine) return;
        onSearch(null);
        setFailure({ words: error.message, needsModel: error instanceof ApiError && error.status === NO_MODEL });
      })
      .finally(() => {
        if (asking.current === mine) setWriting(false);
      });
  };

  return {
    ...{ isOn, words, isWriting, described, failure, setWords, ask },
    open: () => startOver(true),
    close: () => startOver(false),
  };
}

/** The search box while it takes a sentence. */
export function DescribeInput({ describing }: { describing: Describing }) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);
  return (
    <>
      <label class={SR} for="aa-s3-words">
        Describe the files you want
      </label>
      <input
        id="aa-s3-words"
        ref={input}
        class={INPUT}
        value={describing.words}
        maxLength={WORDS_MOST}
        autocomplete="off"
        placeholder="Describe the files you want, in your own words"
        onInput={(event) => describing.setWords(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") describing.ask(event.currentTarget.value);
          if (event.key === "Escape") describing.close();
        }}
      />
      <span class={KEY} aria-hidden="true">
        Enter
      </span>
    </>
  );
}

function Tries({ onAsk }: { onAsk: (words: string) => void }) {
  return (
    <div class={TRIES}>
      <span>Try</span>
      {EXAMPLES.map((example) => (
        <button key={example} type="button" class={LINK} onClick={() => onAsk(example)}>
          {example}
        </button>
      ))}
    </div>
  );
}

/** 'Read big as over 1 GB, this week as the last 7 days.' */
function Readings({ readings }: { readings: DescribedSearch["readings"] }) {
  if (!readings.length) return null;
  return (
    <span class="tw:text-muted">
      {"Read "}
      {readings.map((reading, at) => (
        <span key={reading.words}>
          {at ? ", " : ""}
          <b class="tw:font-semibold tw:text-ink">{reading.words}</b>
          {` as ${reading.means}`}
        </span>
      ))}
      .
    </span>
  );
}

/** Hands the sentence to the agent, saying first what that sends. */
function AskInstead({ words }: { words: string }) {
  return (
    <span class="tw:text-muted">
      {"Not it? "}
      <button type="button" class={LINK} onClick={() => askAgent(words)}>
        Ask the agent instead
      </button>
      {" (it sends file names to your model)"}
    </span>
  );
}

function DescribedNote({ described, uri }: { described: Described; uri: string }) {
  const { asked, search } = described;
  return (
    <p class={NOTE} role="status">
      <Readings readings={search.readings} />
      {search.left_out ? <span>{search.left_out}</span> : null}
      {search.ranking ? (
        <span>
          {`That's an order, not a search. `}
          <a class={LINK} href={rankingRoute(search, uri)}>{`Open the ${search.ranking} files`}</a>
        </span>
      ) : null}
      <AskInstead words={asked} />
    </p>
  );
}

/**
 * The line under the search box: examples to try, that the search is being written, how it was read, or why there's
 * none, with the agent to turn to.
 */
export function DescribeLine({ describing, uri }: { describing: Describing; uri: string }) {
  const { described, failure } = describing;
  if (describing.isWriting) {
    return (
      <p class={WAITING} role="status">
        <span class={SPIN} aria-hidden="true" />
        Turning that into a search…
      </p>
    );
  }
  if (failure) {
    return (
      <p class={NOTE} role="alert">
        {failure.words}
        {failure.needsModel ? (
          <a class={LINK} href={`#/${AGENT_PAGE}`}>
            Pick a model on the agent's page
          </a>
        ) : (
          <AskInstead words={describing.words} />
        )}
      </p>
    );
  }
  if (!describing.isOn) return null;
  return described ? <DescribedNote described={described} uri={uri} /> : <Tries onAsk={describing.ask} />;
}
