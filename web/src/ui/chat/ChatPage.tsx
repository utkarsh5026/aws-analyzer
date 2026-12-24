/**
 * Bedrock's Chat page: a conversation with a knowledge base, one column wide. Everything a question is asked with (whose
 * documents answer, all of them or some files, the model, an answer or only a search, the settings) is in the question box, so nothing opens down
 * the side but an answer's sources (SidePanel). The answer is written in as Bedrock streams it, then its citations
 * open the passages beside it, and each passage its file, open where the passage is (SourceDocument): once a file is
 * shown, the next citations open theirs. A question follows up on the ones before it, as the notebook's chat does; New
 * chat starts over and keeps the old one, which History has. A knowledge base's own page has the same chat as a tab, on
 * that knowledge base only (`pinnedKb`), under its row of tabs.
 */

import { ArrowDown, BookOpen, Cpu, Plus } from "lucide-preact";
import type { ComponentChildren } from "preact";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import type { ChatChoices, ChatTurn } from "../../api/chat";
import { CHAT_PAGE } from "../../lib/bedrock";
import { type ChatPlace, isInS3, type KeptChat, turnParts } from "../../lib/chat";
import { kbChoices, modelChoices } from "../../lib/choices";
import { BedrockTabs } from "../bedrock/BedrockTabs";
import { Icon } from "../Icon";
import { LOADING, SR } from "../look";
import { ChoicePicker, type PickerWords } from "./ChoicePicker";
import { Composer } from "./Composer";
import { FilePicker } from "./FilePicker";
import { History, TOP_BUTTON, turnId } from "./History";
import { ModeMenu } from "./ModeMenu";
import { SettingsPopup } from "./SettingsPopup";
import { Passages, SidePanel } from "./SidePanel";
import { SourceDocument } from "./SourceDocument";
import { Start } from "./Start";
import { Trouble, Turn, Unanswered, Writing } from "./Turn";
import { type Asking, useChat, useSettings } from "./useChat";

/**
 * `--chat-top` is where the chat starts once it's scrolled: under Bedrock's tabs, or under a knowledge base's,
 * where the column is narrower so the Ask button in the corner stays clear of the question box.
 */
const WHOLE_PAGE = "tw:[--chat-top:calc(var(--bar)_+_53px)] tw:[--chat-width:780px]";
const UNDER_TABS = "tw:[--chat-top:calc(var(--bar)_+_43px)] tw:[--chat-width:720px]";
const PAGE = [
  "aa-chat tw:flex tw:flex-col tw:-mb-20 tw:min-h-[calc(100vh_-_var(--chat-top))]",
  "tw:[:where(&)_:is(button,select,textarea,input)]:[font-family:inherit]",
  "tw:[&_:is(button,select,textarea,input):focus-visible]:[outline:2px_solid_var(--focus)]",
  "tw:[&_:is(button,select,textarea,input):focus-visible]:[outline-offset:2px]",
].join(" ");
const ACTIONS =
  "aa-chat-head tw:sticky tw:top-[var(--chat-top)] tw:z-4 tw:flex tw:justify-end tw:gap-2 tw:py-2.5 tw:bg-page";
const BODY = [
  "aa-chat-body tw:grid tw:flex-1 tw:grid-cols-[minmax(0,1fr)] tw:gap-7 tw:items-start",
  "tw:[&.aa-beside]:grid-cols-[minmax(0,1fr)_minmax(320px,380px)]",
  "tw:[&:has(.aa-chat-document)]:grid-cols-[minmax(0,1fr)_minmax(420px,1.1fr)]",
].join(" ");
const MAIN = "aa-chat-main tw:flex tw:flex-col tw:min-w-0 tw:h-full tw:w-full tw:max-w-[var(--chat-width)] tw:mx-auto";
const DOCK = [
  "aa-chat-dock tw:sticky tw:bottom-0 tw:z-3 tw:mt-auto tw:pt-8 tw:pb-5",
  "tw:[background:linear-gradient(transparent,var(--page)_34%)]",
].join(" ");
const LATEST = [
  "aa-chat-latest tw:absolute tw:left-1/2 tw:-translate-x-1/2 tw:-top-2 tw:inline-flex tw:items-center tw:py-1",
  "tw:px-3 tw:border tw:border-line-2 tw:rounded-full tw:bg-surface tw:font-sans tw:text-[.8rem] tw:text-ink",
  "tw:cursor-pointer tw:[box-shadow:0_6px_16px_-8px_rgba(43,38,34,.4)] tw:hover:border-accent",
].join(" ");

/** The end counts as seen once it's this far above the window's bottom: clear of the question box, near enough. */
const NEAR_END = "0px 0px -60px 0px";

const KB_WORDS: PickerWords = {
  label: "Knowledge base",
  one: "knowledge base",
  many: "knowledge bases",
  none: "No knowledge bases in this region",
};
const MODEL_WORDS: PickerWords = {
  label: "Model",
  one: "model",
  many: "models",
  none: "No text models in this region",
};

/** The source open beside the conversation: which turn's, and its number. */
interface OpenSource {
  turn: number;
  source: number;
}

/**
 * Keeps the newest words in view while the reader is at the end, and leaves the page where it is once they scroll up;
 * `isAtEnd` says which. Before the first question there's no end to follow, and the page stays put.
 */
function useFollowEnd(changes: unknown[]) {
  const end = useRef<HTMLDivElement>(null);
  const [isAtEnd, setAtEnd] = useState(true);
  const atEnd = useRef(true);
  useEffect(() => {
    const mark = end.current;
    if (!mark) return;
    const watcher = new IntersectionObserver(
      ([seen]) => {
        atEnd.current = Boolean(seen?.isIntersecting);
        setAtEnd(atEnd.current);
      },
      { rootMargin: NEAR_END },
    );
    watcher.observe(mark);
    return () => watcher.disconnect();
  }, [end.current]);
  const toEnd = useCallback(() => {
    atEnd.current = true;
    window.scrollTo({ top: document.documentElement.scrollHeight });
  }, []);
  useLayoutEffect(() => {
    if (atEnd.current && end.current) toEnd();
  }, changes);
  return { end, isAtEnd, toEnd };
}

interface PickersProps {
  choices: ChatChoices | null;
  problem: string;
  place: ChatPlace;
  busy: boolean;
  /** Whether the chat is on one knowledge base's page, which then isn't picked. */
  isPinned: boolean;
  opensUp: boolean;
  onKb: (kb: string) => void;
  onFiles: (files: string[]) => void;
  onModel: (model: string) => void;
}

function Pickers({ choices, problem, place, busy, isPinned, opensUp, onKb, onFiles, onModel }: PickersProps) {
  const kbs = useMemo(() => (choices ? kbChoices(choices.kbs) : null), [choices]);
  const models = useMemo(() => (choices ? modelChoices(choices.models) : null), [choices]);
  const shared = { problem, disabled: busy, opensUp };
  return (
    <>
      {isPinned ? null : (
        <ChoicePicker
          {...shared}
          words={KB_WORDS}
          icon={BookOpen}
          isLeading
          choices={kbs}
          value={place.kb}
          onPick={onKb}
        />
      )}
      {place.kb && choices ? (
        <FilePicker key={place.kb} kb={place.kb} picked={place.files} opensUp={opensUp} onPick={onFiles} />
      ) : null}
      <ChoicePicker {...shared} words={MODEL_WORDS} icon={Cpu} choices={models} value={place.model} onPick={onModel} />
    </>
  );
}

interface TurnSourcesProps {
  turn: ChatTurn;
  picked: number;
  /** Whether the picked source's file is shown rather than its passage. */
  isDocument: boolean;
  onDocument: (isDocument: boolean) => void;
  onPick: (number: number) => void;
  onClose: () => void;
}

function TurnSources({ turn, picked, isDocument, onDocument, onPick, onClose }: TurnSourcesProps) {
  const sources = useMemo(() => turnParts(turn.report).sources, [turn.report]);
  const source = sources.find((each) => each.number === picked);
  if (isDocument && source && isInS3(source.uri)) {
    return (
      <SidePanel title="Document" onClose={onClose}>
        <SourceDocument source={source} sources={sources} onPick={onPick} onPassages={() => onDocument(false)} />
      </SidePanel>
    );
  }
  const showDocument = (number: number) => {
    onPick(number);
    onDocument(true);
  };
  return (
    <SidePanel title={turn.retrieve_only ? "Passages" : "Sources"} onClose={onClose}>
      <Passages sources={sources} picked={picked} onDocument={showDocument} />
    </SidePanel>
  );
}

interface ChatPageProps {
  args: Record<string, string>;
  /** The knowledge base whose page this is a tab of, by name or ID ('' on the Chat page itself). */
  pinnedKb?: string;
}

/** The Chat page; the address's kb= picks the knowledge base, and question= is written in the box, not sent. */
export function ChatPage({ args, pinnedKb = "" }: ChatPageProps) {
  const isPinned = pinnedKb !== "";
  const settings = useSettings();
  const chat = useChat(settings.values, { asked: args.kb ?? "", pinned: pinnedKb });
  const [draft, setDraft] = useState(args.question ?? "");
  const [open, setOpen] = useState<OpenSource | null>(null);
  const [isDocument, setDocument] = useState(false);
  const [retrieveOnly, setRetrieveOnly] = useState(false);
  const { choices, problem, place, turns, answering, failed, note } = chat;
  const { end, isAtEnd, toEnd } = useFollowEnd([turns.length, answering?.written, failed, note]);

  const busy = answering !== null;
  const kb = choices?.kbs.find((each) => each.id === place.kb);
  const hasTurns = turns.length > 0 || busy || failed !== null;
  const isMissing = isPinned && choices !== null && choices.kbs.length > 0 && !kb;
  const isElsewhere = (each: KeptChat) => each.id !== place.chat && (!isPinned || each.kb === place.kb);
  const earlier = chat.earlier.filter(isElsewhere);
  const Heading = isPinned ? "h2" : "h1";
  const lastQuestion = failed?.question ?? turns.at(-1)?.question ?? "";

  const closeSources = useCallback(() => setOpen(null), []);
  const ask = (asking: Asking) => {
    toEnd();
    setDraft("");
    chat.ask(asking);
  };
  const showSource = (turn: number, source: number) =>
    setOpen((now) => (now?.turn === turn && now.source === source ? null : { turn, source }));
  const startOver = () => {
    closeSources();
    chat.startOver();
  };

  const troubles: ComponentChildren[] = [
    ...(problem ? [`Couldn't read the knowledge bases and models: ${problem}`] : []),
    ...(choices?.problems ?? []),
    ...(isMissing ? [`There's no knowledge base called ${pinnedKb} in ${choices.region || "this region"}.`] : []),
    ...(note ? [note] : []),
  ].map((said) => <Trouble key={said}>{said}</Trouble>);
  const notes = troubles.length ? <div class="tw:flex tw:flex-col tw:gap-2">{troubles}</div> : null;

  const composer = (large: boolean) => (
    <Composer
      large={large}
      draft={draft}
      busy={busy}
      disabled={!place.kb}
      placeholder={large ? "What do you want to know?" : "Ask a follow-up…"}
      last={lastQuestion}
      retrieveOnly={retrieveOnly}
      onSend={(question) => ask({ question, retrieveOnly })}
      onStop={chat.stop}
    >
      <Pickers
        choices={choices}
        problem={problem}
        place={place}
        busy={busy}
        isPinned={isPinned}
        opensUp={!large}
        onKb={(picked) => {
          closeSources();
          chat.pickKb(picked);
        }}
        onFiles={chat.pickFiles}
        onModel={chat.pickModel}
      />
      <ModeMenu retrieveOnly={retrieveOnly} opensUp={!large} onPick={setRetrieveOnly} />
      <SettingsPopup
        offered={settings.offered}
        values={settings.values}
        problem={settings.problem}
        busy={busy}
        opensUp={!large}
        onChange={settings.change}
        onReset={settings.reset}
      />
    </Composer>
  );
  const openTurn = open ? turns[open.turn] : undefined;
  const actions = (
    <>
      <History
        turns={turns}
        earlier={earlier}
        busy={busy}
        onOpen={(picked) => {
          closeSources();
          chat.open(picked.id, { kb: picked.kb, model: picked.model });
        }}
      />
      {hasTurns ? (
        <button type="button" class={TOP_BUTTON} disabled={busy} onClick={startOver}>
          <Icon of={Plus} size={14} />
          New chat
        </button>
      ) : null}
    </>
  );

  return (
    <>
      {isPinned ? null : <BedrockTabs on={CHAT_PAGE}>{actions}</BedrockTabs>}
      <section class={`${PAGE} ${isPinned ? UNDER_TABS : WHOLE_PAGE}`}>
        {isPinned && (hasTurns || earlier.length) ? <div class={ACTIONS}>{actions}</div> : null}
        <div class={`${BODY}${openTurn ? " aa-beside" : ""}`}>
          {chat.isOpening ? (
            <p class={`${LOADING} tw:pt-8`}>Opening the conversation…</p>
          ) : hasTurns ? (
            <div class={MAIN}>
              <Heading class={SR}>Chat with {kb?.name ?? "a knowledge base"}</Heading>
              <div class="aa-chat-log tw:flex tw:flex-col tw:gap-11 tw:pt-8">
                {turns.map((turn, index) => (
                  <Turn
                    key={index}
                    id={turnId(index)}
                    turn={turn}
                    picked={open?.turn === index ? open.source : 0}
                    busy={busy}
                    onSource={(source) => showSource(index, source)}
                    onAsk={ask}
                  />
                ))}
                {answering ? <Writing answering={answering} /> : null}
                {failed ? <Unanswered failed={failed} onRetry={() => ask(failed)} /> : null}
                {notes}
              </div>
              <div ref={end} />
              <div class={DOCK}>
                {isAtEnd ? null : (
                  <button type="button" class={LATEST} onClick={toEnd}>
                    <Icon of={ArrowDown} size={13} />
                    Latest
                  </button>
                )}
                {composer(false)}
              </div>
            </div>
          ) : (
            <Start
              choices={choices}
              kb={kb}
              heading={Heading}
              composer={composer(true)}
              notes={notes}
              onAsk={(question) => ask({ question, retrieveOnly: false })}
            />
          )}
          {openTurn && open ? (
            <TurnSources
              turn={openTurn}
              picked={open.source}
              isDocument={isDocument}
              onDocument={setDocument}
              onPick={(source) => setOpen({ ...open, source })}
              onClose={closeSources}
            />
          ) : null}
        </div>
      </section>
    </>
  );
}
