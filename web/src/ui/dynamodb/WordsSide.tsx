/**
 * The Query tab's words side: say what you want from the table, and an agent reads its keys, indexes and the shape of its
 * items, tries reads and shows the query that gets it (GET and POST /api/dynamodb/writer/<table>). The conversation is on
 * the left, the query on the right, a version for each time it changed. A query of yours can be checked too: what's
 * wrong with it, why, and one that works. It writes with the Agent page's model and never changes the table.
 */

import { Plus } from "lucide-preact";
import { useCallback, useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { AgentCall } from "../../api/agent";
import type { TablePage } from "../../api/dynamodb";
import { type WriterRequest, type WriterTurn, writerRowsAddress } from "../../api/queryWriter";
import { MarkContext, Markdown } from "../../blocks/Markdown";
import { AGENT_PAGE, trailOf } from "../../lib/agent";
import {
  type AskMode,
  FOLLOW_ASKS,
  type FollowAsk,
  requestWords,
  shownVersion,
  startersFor,
  versionsOf,
  WORDS_MODE,
} from "../../lib/queryWriter";
import { Asked, Cites } from "../agent/Answer";
import { AgentMark } from "../agent/parts";
import { Trail } from "../agent/Work";
import { Working } from "../agent/Working";
import { CodeText } from "../Coloured";
import { Icon } from "../Icon";
import { B_NOTE, CHIP, GHOST, QUIET } from "../look";
import { SmallTrouble, Trouble } from "../nim/Said";
import { Waiting } from "../scenes/Scene";
import { QueryCard, Versions } from "./QueryCard";
import type { Writer } from "./useWriter";
import { WriterBox } from "./WriterBox";
import { takeRequest, wordsRequest } from "./writerRequest";

/** Before anything was asked: one column in the middle. */
export const START = "aa-qw-start tw:flex tw:flex-col tw:gap-4 tw:w-full tw:max-w-[720px] tw:mx-auto tw:pt-8";
/** Once something was: what's asked on the left, the query on the right. */
export const BENCH = [
  "aa-qw tw:grid tw:grid-cols-[minmax(340px,5fr)_minmax(0,7fr)] tw:gap-6 tw:items-start",
  "tw:[scroll-margin-top:calc(var(--bar)_+_58px)]",
].join(" ");
const TALK = [
  "aa-qw-talk tw:sticky tw:top-[calc(var(--bar)_+_58px)] tw:flex tw:flex-col tw:gap-3 tw:min-w-0",
  "tw:max-h-[calc(100vh_-_var(--bar)_-_74px)] tw:[&_.aa-ag-trail]:[--ag-in:34px]",
  "tw:[&_.aa-ag-asked]:max-w-[92%] tw:[&_.aa-ag-question]:text-[.94rem]",
].join(" ");
const LOG = [
  "aa-qw-log tw:flex tw:flex-col tw:gap-7 tw:min-h-0 tw:overflow-y-auto tw:pr-1 tw:[scrollbar-width:thin]",
  "tw:[&_>_*]:flex-none",
].join(" ");
const DOCK = "aa-qw-dock tw:flex tw:flex-none tw:flex-col tw:gap-2.5";
const PASTED = [
  "aa-qw-pasted tw:self-end tw:max-w-[92%] tw:max-h-48 tw:m-0 tw:mt-2 tw:py-2 tw:px-3 tw:box-border tw:overflow-auto",
  "tw:border tw:border-line-2 tw:rounded-lg tw:bg-surface tw:text-[.76rem] tw:leading-[1.55]",
].join(" ");
const REPLY = "tw:grid tw:grid-cols-[26px_minmax(0,1fr)] tw:gap-x-3 tw:items-start";

function AskChips({ asks, disabled, onAsk }: { asks: FollowAsk[]; disabled: boolean; onAsk: (words: string) => void }) {
  return (
    <div class="aa-qw-chips tw:flex tw:flex-wrap tw:gap-1.5">
      {asks.map((ask) => (
        <button
          key={ask.label}
          type="button"
          class={`${CHIP} tw:[&:is(html_*)]:[font-family:inherit]`}
          disabled={disabled}
          onClick={() => onAsk(ask.words)}
        >
          {ask.label}
        </button>
      ))}
    </div>
  );
}

/** What was asked: the words, and the query and error pasted with them. */
function Request({ turn }: { turn: WriterTurn }) {
  return (
    <div class="tw:flex tw:flex-col">
      <Asked question={requestWords(turn)} command="" />
      {turn.code ? (
        <pre class={PASTED}>
          <CodeText text={turn.code} />
        </pre>
      ) : null}
      {turn.error ? <pre class={`${PASTED} tw:text-bad tw:font-mono tw:whitespace-pre-wrap`}>{turn.error}</pre> : null}
    </div>
  );
}

interface TurnProps {
  turn: WriterTurn;
  calls: Map<number, AgentCall>;
  picked: number;
  onCite: (ref: number) => void;
  /** Whether its query is the one shown beside the conversation. */
  isShown: boolean;
  onShow: () => void;
}

function Turn({ turn, calls, picked, onCite, isShown, onShow }: TurnProps) {
  const cites = useCallback(
    (text: string) => <Cites text={text} calls={calls} picked={picked} onCite={onCite} />,
    [calls, picked, onCite],
  );
  const hasStopped = Boolean(turn.stopped) && !turn.answer.length;
  return (
    <article class="aa-qw-turn tw:flex tw:flex-col tw:gap-4">
      <Request turn={turn} />
      <div class={REPLY}>
        <AgentMark size={26} />
        <div class="tw:flex tw:flex-col tw:gap-2.5 tw:min-w-0">
          <Trail
            items={trailOf(turn.calls)}
            plan={[]}
            took={turn.seconds}
            trouble={Boolean(turn.problem)}
            picked={picked}
            onPick={onCite}
          />
          {turn.problem ? <SmallTrouble class={`${B_NOTE} aa-b-warn`}>{turn.problem}</SmallTrouble> : null}
          {hasStopped ? <p class={`${QUIET} tw:m-0`}>It stopped before it wrote a query.</p> : null}
          <MarkContext.Provider value={cites}>
            <Markdown nodes={turn.answer} />
          </MarkContext.Provider>
          {turn.draft && !isShown ? (
            <button type="button" class={`${GHOST} tw:self-start`} onClick={onShow}>
              Show “{turn.draft.title}”
            </button>
          ) : null}
        </div>
      </div>
    </article>
  );
}

function NoModel() {
  return (
    <p class={B_NOTE}>
      Asking in words needs a model, and none is set up yet.{" "}
      <a href={`#/${AGENT_PAGE}`}>Set one up on the Agent page</a>, or pick fields, which needs none.
    </p>
  );
}

interface WordsSideProps {
  page: TablePage;
  writer: Writer;
  /** Whether a query is pasted to be checked, rather than asked for. */
  isCheck: boolean;
  onMode: (mode: AskMode) => void;
}

/** The Query tab of `page`'s table, asked in words or with a query to check. */
export function WordsSide({ page, writer, isCheck, onMode }: WordsSideProps) {
  const { name, ttl_attribute: ttlAttribute } = page.table;
  const { setup, problem, turns, writing, notes } = writer;
  const [version, setVersion] = useState(0);
  const [picked, setPicked] = useState(0);
  const [seed, setSeed] = useState({ text: "", times: 0 });
  const bench = useRef<HTMLDivElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const isReady = Boolean(setup?.model.ready);
  const isBusy = writing !== null;

  const cite = useCallback((ref: number) => setPicked((now) => (now === ref ? 0 : ref)), []);
  const calls = useMemo(
    () => new Map(turns.flatMap((turn) => turn.calls).map((call) => [call.ref, call] as const)),
    [turns],
  );
  const ask = (request: WriterRequest) => {
    setPicked(0);
    setVersion(0);
    if (isCheck) onMode(WORDS_MODE);
    void writer.ask(request);
  };
  const askWords = (words: string) => ask(wordsRequest(name, words));

  useEffect(() => {
    if (!setup) return;
    const left = takeRequest(name);
    if (!left) return;
    if (isReady && !isBusy && !left.isDraft) ask(left.request);
    else setSeed((now) => ({ text: left.request.words, times: now.times + 1 }));
  }, [Boolean(setup)]);

  useEffect(() => {
    if (!turns.length && !isBusy) return;
    log.current?.scrollTo({ top: log.current.scrollHeight });
    bench.current?.scrollIntoView({ block: "start" });
  }, [turns.length, isBusy]);

  if (!setup) {
    return problem ? <Trouble>{problem}</Trouble> : <Waiting service="dynamodb">Opening the query tab…</Waiting>;
  }

  const box = (
    <WriterBox
      table={name}
      isCheck={isCheck}
      onMode={onMode}
      hasTurns={turns.length > 0}
      isBusy={isBusy}
      isReady={isReady}
      seed={seed}
      onAsk={ask}
      onStop={writer.stop}
    />
  );
  const said = [...notes, ...(problem ? [problem] : [])].map((note) => (
    <SmallTrouble key={note} class={`${B_NOTE} aa-b-warn`}>
      {note}
    </SmallTrouble>
  ));

  if (!turns.length && !isBusy) {
    return (
      <div class={START}>
        <div>
          <h2 class="tw:m-0 tw:text-[1.3rem] tw:font-semibold">What do you want from {name}?</h2>
          <p class="tw:mt-1 tw:mb-0 tw:text-muted tw:text-[.92rem] tw:leading-[1.55]">
            It reads the table's keys, indexes and the shape of its items, writes the query, and tries it before showing
            it to you.
          </p>
        </div>
        {isReady ? null : <NoModel />}
        {box}
        <AskChips
          asks={startersFor(page).map((words) => ({ label: words, words }))}
          disabled={false}
          onAsk={(words) => (isReady ? askWords(words) : setSeed((now) => ({ text: words, times: now.times + 1 })))}
        />
        {said}
      </div>
    );
  }

  const versions = versionsOf(turns);
  const shown = shownVersion(turns, version);
  return (
    <div ref={bench} class={BENCH}>
      <div class={TALK}>
        <div class="tw:flex tw:items-center tw:gap-2">
          <span class={QUIET}>{setup.model.model}</span>
          <button type="button" class={`${GHOST} tw:ml-auto`} disabled={isBusy} onClick={writer.startOver}>
            <Icon of={Plus} />
            Start over
          </button>
        </div>
        <div ref={log} class={LOG}>
          {turns.map((turn) => (
            <Turn
              key={turn.number}
              turn={turn}
              calls={calls}
              picked={picked}
              onCite={cite}
              isShown={turn.number === shown?.number}
              onShow={() => setVersion(turn.number)}
            />
          ))}
          {writing ? <Working work={writing.work} startedAt={writing.startedAt} /> : null}
          {said}
        </div>
        <div class={DOCK}>
          {shown && !isBusy ? <AskChips asks={FOLLOW_ASKS} disabled={!isReady} onAsk={askWords} /> : null}
          {box}
        </div>
      </div>
      <div class="tw:min-w-0">
        {shown?.draft ? (
          <QueryCard
            key={shown.number}
            draft={shown.draft}
            rowsAddress={(step, start) => writerRowsAddress(name, step.read, start)}
            ttlAttribute={ttlAttribute}
            aside={<Versions versions={versions} shown={shown.number} onPick={setVersion} />}
          />
        ) : (
          <p class={`${B_NOTE} aa-qw-none`}>
            {isBusy ? "The query shows here once it has been tried on the table." : "No query yet: ask for one."}
          </p>
        )}
      </div>
    </div>
  );
}
