/**
 * Where a request to the Query writer is typed: words, or on its check side a query that doesn't do what it should with
 * the error it gave. Enter sends the words (Shift Enter starts a new line), Ctrl Enter a pasted query. The round button
 * stops the writer while it works.
 */

import { ArrowUp, Bug, PenLine, Square } from "lucide-preact";
import { useEffect, useRef, useState } from "preact/hooks";
import type { WriterRequest } from "../../api/queryWriter";
import { isSendKey } from "../../lib/chat";
import { whyNotAsk } from "../../lib/queryWriter";
import { Icon } from "../Icon";
import { QUIET, SEG } from "../look";
import { keepShares, sharesValues } from "./writerRequest";

const BOX = [
  "aa-qw-box tw:flex tw:flex-col tw:gap-2 tw:p-3 tw:border tw:border-line-2 tw:rounded-xl tw:bg-surface",
  "tw:focus-within:border-accent tw:[transition:border-color_.15s_ease] tw:motion-reduce:[transition:none]",
].join(" ");
const AREA = [
  "tw:w-full tw:box-border tw:resize-none tw:border-0 tw:bg-transparent tw:text-ink tw:p-1 tw:leading-[1.5]",
  "tw:focus:[outline:none] tw:placeholder:text-muted",
].join(" ");
const WORDS = `aa-qw-words ${AREA} tw:[font-family:inherit] tw:text-[.98rem]`;
const CODE = `aa-qw-code ${AREA} tw:font-mono tw:text-[.82rem] tw:min-h-[132px] tw:whitespace-pre tw:overflow-auto`;
const ERROR = `aa-qw-error ${AREA} tw:font-mono tw:text-[.8rem] tw:border-t tw:border-t-line tw:pt-2`;
export const SEND = [
  "aa-qw-send tw:grid tw:place-items-center tw:w-9 tw:h-9 tw:flex-none tw:border-0 tw:rounded-lg tw:bg-accent",
  "tw:text-surface tw:cursor-pointer tw:hover:bg-accent-deep tw:disabled:opacity-35 tw:disabled:cursor-default",
  "tw:[&.aa-stop]:bg-ink",
].join(" ");
function Modes({ isCheck, onPick }: { isCheck: boolean; onPick: (isCheck: boolean) => void }) {
  return (
    <fieldset
      class={`aa-qw-modes ${SEG} tw:[&:is(html_*)_button]:[font-family:inherit] tw:[&_button]:inline-flex tw:[&_button]:items-center tw:[&_button]:gap-1.5`}
    >
      <legend class="aa-sr tw:sr-only">What to do</legend>
      <button type="button" class={isCheck ? "" : "aa-on"} aria-pressed={!isCheck} onClick={() => onPick(false)}>
        <Icon of={PenLine} />
        Write a query
      </button>
      <button type="button" class={isCheck ? "aa-on" : ""} aria-pressed={isCheck} onClick={() => onPick(true)}>
        <Icon of={Bug} />
        Check my query
      </button>
    </fieldset>
  );
}

interface WriterBoxProps {
  table: string;
  startsAsCheck: boolean;
  hasTurns: boolean;
  isBusy: boolean;
  isReady: boolean;
  /** Words to put in the box, again each time `times` changes. */
  seed: { text: string; times: number };
  onAsk: (request: WriterRequest) => void;
  onStop: () => void;
}

export function WriterBox({ table, startsAsCheck, hasTurns, isBusy, isReady, seed, onAsk, onStop }: WriterBoxProps) {
  const [isCheck, setCheck] = useState(startsAsCheck);
  const [words, setWords] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [shares, setShares] = useState(() => sharesValues(table));
  const typed = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!seed.times) return;
    setCheck(false);
    setWords(seed.text);
    typed.current?.focus();
  }, [seed.times]);

  const request: WriterRequest = {
    words,
    code: isCheck ? code : "",
    error: isCheck ? error : "",
    shares_values: shares,
  };
  const missing = whyNotAsk(request, isCheck);
  const send = () => {
    if (missing || isBusy || !isReady) return;
    onAsk(request);
    setWords("");
    setCode("");
    setError("");
    setCheck(false);
  };
  const sendOnEnter = (event: KeyboardEvent) => {
    if (!isSendKey(event)) return;
    event.preventDefault();
    send();
  };
  const sendOnControlEnter = (event: KeyboardEvent) => {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) send();
  };
  const share = (isShared: boolean) => {
    setShares(isShared);
    keepShares(table, isShared);
  };
  const asksFor = hasTurns ? "Change it, or ask why…" : "Say what you want from this table, in your own words";

  return (
    <form
      class={BOX}
      aria-label="Ask the query writer"
      onSubmit={(event) => {
        event.preventDefault();
        send();
      }}
    >
      {isCheck ? (
        <>
          <textarea
            class={CODE}
            aria-label="Your query"
            placeholder={"Paste the query: Python, AWS CLI, JavaScript or PartiQL"}
            spellcheck={false}
            value={code}
            onInput={(event) => setCode(event.currentTarget.value)}
            onKeyDown={sendOnControlEnter}
          />
          <textarea
            class={ERROR}
            rows={2}
            aria-label="The error it gave"
            placeholder="The error it gave, if any"
            spellcheck={false}
            value={error}
            onInput={(event) => setError(event.currentTarget.value)}
            onKeyDown={sendOnControlEnter}
          />
        </>
      ) : null}
      <textarea
        ref={typed}
        class={`${WORDS}${isCheck ? " tw:border-t tw:border-t-line tw:pt-2" : ""}`}
        rows={isCheck ? 1 : 2}
        aria-label="What you want"
        placeholder={isCheck ? "What it should do, or what it gets wrong (optional)" : asksFor}
        value={words}
        onInput={(event) => setWords(event.currentTarget.value)}
        onKeyDown={sendOnEnter}
      />
      <div class="tw:flex tw:items-center tw:gap-3">
        <div class="tw:flex tw:flex-1 tw:flex-wrap tw:items-center tw:gap-x-3 tw:gap-y-2">
          <Modes isCheck={isCheck} onPick={setCheck} />
          <label
            class={`${QUIET} tw:inline-flex tw:items-center tw:gap-1.5 tw:cursor-pointer tw:[&]:text-[.8rem]`}
            title="It can then see how an attribute's values are written, such as FAILED or failed. It never sees an item."
          >
            <input type="checkbox" checked={shares} onChange={(event) => share(event.currentTarget.checked)} />
            Let it see values
          </label>
        </div>
        {isBusy ? (
          <button type="button" class={`${SEND} aa-stop`} aria-label="Stop" title="Stop" onClick={onStop}>
            <Icon of={Square} alone size={13} />
          </button>
        ) : (
          <button
            type="submit"
            class={SEND}
            aria-label="Ask"
            title={missing || (isReady ? "Ask" : "Set up a model first")}
            disabled={Boolean(missing) || !isReady}
          >
            <Icon of={ArrowUp} alone size={17} />
          </button>
        )}
      </div>
    </form>
  );
}
