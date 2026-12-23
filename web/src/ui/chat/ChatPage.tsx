/**
 * Bedrock chat's page: a conversation with a knowledge base, one column wide. A slim bar says whose documents answer
 * and with which model; the answer is written in as Bedrock streams it, then its citations open the passages beside
 * it (SidePanel), and each passage its file, open where the passage is (SourceDocument): once a file is shown, the
 * next citations open theirs. A question follows up on the ones before it, as the notebook's chat does; New chat starts over and
 * keeps the old one to go back to (Start). The settings every question is sent with open in the same panel, and so does the
 * conversation so far, to jump around in, copy or download (ConversationPanel). A knowledge base's own page has the same
 * chat as a tab, on that knowledge base only (`pinnedKb`), under its row of tabs.
 */

import { ArrowDown, MessagesSquare, Plus, SlidersHorizontal } from "lucide-preact";
import type { ComponentChildren } from "preact";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import type { ChatChoices, ChatTurn } from "../../api/chat";
import { type ChatPlace, isInS3, turnParts } from "../../lib/chat";
import { kbChoices, modelChoices } from "../../lib/choices";
import { fieldsInUse } from "../../lib/settings";
import { Icon } from "../Icon";
import { GHOST, LOADING, SR } from "../look";
import { ChoicePicker, type PickerWords } from "./ChoicePicker";
import { Composer } from "./Composer";
import { ConversationPanel, turnId } from "./ConversationPanel";
import { Settings } from "./Settings";
import { Passages, SidePanel } from "./SidePanel";
import { SourceDocument } from "./SourceDocument";
import { Start } from "./Start";
import { Trouble, Turn, Unanswered, Writing } from "./Turn";
import { type Asking, keep, kept, useChat, useSettings } from "./useChat";

/** `--chat-top` is where the chat starts once it's scrolled: under the app's bar, or under a page's tabs too. */
const WHOLE_PAGE = "tw:-mt-7 tw:[--chat-top:var(--bar)]";
const UNDER_TABS = "tw:[--chat-top:calc(var(--bar)_+_43px)]";
const PAGE = [
  "aa-chat tw:flex tw:flex-col tw:-mb-20 tw:min-h-[calc(100vh_-_var(--chat-top))]",
  "tw:[:where(&)_:is(button,select,textarea,input)]:[font-family:inherit]",
  "tw:[&_:is(button,select,textarea,input):focus-visible]:[outline:2px_solid_var(--focus)]",
  "tw:[&_:is(button,select,textarea,input):focus-visible]:[outline-offset:2px]",
].join(" ");
const TOP = [
  "aa-chat-head tw:sticky tw:top-[var(--chat-top)] tw:z-4 tw:flex tw:items-center tw:gap-x-4 tw:py-2.5 tw:bg-page",
  "tw:border-b tw:border-line",
].join(" ");
const TOP_BUTTON = `${GHOST} tw:inline-flex tw:items-center tw:whitespace-nowrap tw:disabled:opacity-50 tw:h-8`;
const BODY = [
  "aa-chat-body tw:grid tw:flex-1 tw:grid-cols-[minmax(0,1fr)] tw:gap-7 tw:items-start",
  "tw:[&.aa-beside]:grid-cols-[minmax(0,1fr)_minmax(320px,380px)]",
  "tw:[&:has(.aa-chat-document)]:grid-cols-[minmax(0,1fr)_minmax(420px,1.1fr)]",
].join(" ");
const MAIN = "aa-chat-main tw:flex tw:flex-col tw:min-w-0 tw:h-full tw:w-full tw:max-w-[760px] tw:mx-auto";
const DOCK = [
  "aa-chat-dock tw:sticky tw:bottom-0 tw:z-3 tw:mt-auto tw:pt-8 tw:pb-5",
  "tw:[background:linear-gradient(transparent,var(--page)_34%)]",
].join(" ");
const LATEST = [
  "aa-chat-latest tw:absolute tw:left-1/2 tw:-translate-x-1/2 tw:-top-2 tw:inline-flex tw:items-center tw:py-1",
  "tw:px-3 tw:border tw:border-line-2 tw:rounded-full tw:bg-surface tw:font-sans tw:text-[.8rem] tw:text-ink",
  "tw:cursor-pointer tw:[box-shadow:0_6px_16px_-8px_rgba(43,38,34,.4)] tw:hover:border-accent",
].join(" ");

const SETTINGS_OPEN_KEY = "aa-kb-chat-settings-open";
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

/** What's open beside the conversation: the settings, its questions and downloads, or a turn's sources with one of them picked. */
type Beside =
  | { kind: "settings" }
  | { kind: "conversation" }
  | { kind: "sources"; turn: number; source: number }
  | null;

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

function Pickers({
  choices,
  problem,
  place,
  busy,
  isPinned,
  onKb,
  onModel,
}: {
  choices: ChatChoices | null;
  problem: string;
  place: ChatPlace;
  busy: boolean;
  /** Whether the chat is on one knowledge base's page, which then isn't picked. */
  isPinned: boolean;
  onKb: (kb: string) => void;
  onModel: (model: string) => void;
}) {
  const kbs = useMemo(() => (choices ? kbChoices(choices.kbs) : null), [choices]);
  const models = useMemo(() => (choices ? modelChoices(choices.models) : null), [choices]);
  return (
    <>
      {isPinned ? null : (
        <ChoicePicker words={KB_WORDS} choices={kbs} problem={problem} value={place.kb} disabled={busy} onPick={onKb} />
      )}
      <ChoicePicker
        words={MODEL_WORDS}
        choices={models}
        problem={problem}
        value={place.model}
        disabled={busy}
        onPick={onModel}
      />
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
  const [beside, setBeside] = useState<Beside>(() =>
    kept(SETTINGS_OPEN_KEY) === "true" ? { kind: "settings" } : null,
  );
  const [isDocument, setDocument] = useState(false);
  const [retrieveOnly, setRetrieveOnly] = useState(false);
  const { choices, problem, place, turns, answering, failed, note } = chat;
  const { end, isAtEnd, toEnd } = useFollowEnd([turns.length, answering?.written, failed, note]);

  const isSettingsOpen = beside?.kind === "settings";
  useEffect(() => keep(SETTINGS_OPEN_KEY, isSettingsOpen), [isSettingsOpen]);

  const isConversationOpen = beside?.kind === "conversation" && turns.length > 0;
  const busy = answering !== null;
  const kb = choices?.kbs.find((each) => each.id === place.kb);
  const hasTurns = turns.length > 0 || busy || failed !== null;
  const isMissing = isPinned && choices !== null && choices.kbs.length > 0 && !kb;
  const earlier = isPinned ? chat.earlier.filter((each) => each.kb === place.kb) : chat.earlier;
  const Heading = isPinned ? "h2" : "h1";
  const lastQuestion = failed?.question ?? turns.at(-1)?.question ?? "";

  const closeBeside = useCallback(() => setBeside(null), []);
  /** Closes what's beside a conversation being left: anything but the settings, which every one shares. */
  const closeItsPanel = () => setBeside((now) => (now?.kind === "settings" ? now : null));
  const ask = (asking: Asking) => {
    toEnd();
    setDraft("");
    chat.ask(asking);
  };
  const showSource = (turn: number, source: number) =>
    setBeside((now) =>
      now?.kind === "sources" && now.turn === turn && now.source === source ? null : { kind: "sources", turn, source },
    );
  const startOver = () => {
    closeItsPanel();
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
      onMode={setRetrieveOnly}
      onSend={(question) => ask({ question, retrieveOnly })}
      onStop={chat.stop}
    />
  );
  const besideTurn = beside?.kind === "sources" ? turns[beside.turn] : undefined;
  const inUse = settings.offered ? fieldsInUse(settings.offered.fields, settings.values).length : 0;

  return (
    <section class={`${PAGE} ${isPinned ? UNDER_TABS : WHOLE_PAGE}`}>
      <header class={TOP}>
        <Pickers
          choices={choices}
          problem={problem}
          place={place}
          busy={busy}
          isPinned={isPinned}
          onKb={(picked) => {
            closeItsPanel();
            chat.pickKb(picked);
          }}
          onModel={chat.pickModel}
        />
        <span class="tw:ml-auto tw:flex tw:items-center tw:gap-2">
          {turns.length ? (
            <button
              type="button"
              class={TOP_BUTTON}
              aria-pressed={isConversationOpen}
              title="Every question so far, and the conversation to copy or download"
              onClick={() => setBeside(isConversationOpen ? null : { kind: "conversation" })}
            >
              <Icon of={MessagesSquare} size={14} />
              Conversation
            </button>
          ) : null}
          <button
            type="button"
            class={TOP_BUTTON}
            aria-pressed={isSettingsOpen}
            title="What every question is sent with"
            onClick={() => setBeside(isSettingsOpen ? null : { kind: "settings" })}
          >
            <Icon of={SlidersHorizontal} size={14} />
            Settings{inUse ? ` · ${inUse}` : ""}
          </button>
          {hasTurns ? (
            <button type="button" class={TOP_BUTTON} disabled={busy} onClick={startOver}>
              <Icon of={Plus} size={14} />
              New chat
            </button>
          ) : null}
        </span>
      </header>
      <div class={`${BODY}${beside ? " aa-beside" : ""}`}>
        {chat.isOpening ? (
          <p class={LOADING}>Opening the conversation…</p>
        ) : hasTurns ? (
          <div class={MAIN}>
            <Heading class={SR}>Chat with {kb?.name ?? "a knowledge base"}</Heading>
            <div class="aa-chat-log tw:flex tw:flex-col tw:gap-11 tw:pt-8">
              {turns.map((turn, index) => (
                <Turn
                  key={index}
                  id={turnId(index)}
                  turn={turn}
                  picked={beside?.kind === "sources" && beside.turn === index ? beside.source : 0}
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
            earlier={earlier}
            heading={Heading}
            composer={composer(true)}
            notes={notes}
            onAsk={(question) => ask({ question, retrieveOnly: false })}
            onOpen={(earlier) => chat.open(earlier.id, { kb: earlier.kb, model: earlier.model })}
          />
        )}
        {isSettingsOpen ? (
          <SidePanel
            title="Settings"
            onClose={closeBeside}
            actions={
              <button class={GHOST} type="button" disabled={busy} onClick={settings.reset}>
                Reset
              </button>
            }
          >
            {settings.offered ? (
              <Settings
                fields={settings.offered.fields}
                values={settings.values}
                busy={busy}
                onChange={settings.change}
              />
            ) : (
              <p class="tw:m-0 tw:p-4 tw:text-muted">
                {settings.problem ? `Couldn't read the settings: ${settings.problem}` : "Reading the settings…"}
              </p>
            )}
          </SidePanel>
        ) : null}
        {isConversationOpen ? <ConversationPanel turns={turns} onClose={closeBeside} /> : null}
        {besideTurn && beside?.kind === "sources" ? (
          <TurnSources
            turn={besideTurn}
            picked={beside.source}
            isDocument={isDocument}
            onDocument={setDocument}
            onPick={(source) => setBeside({ ...beside, source })}
            onClose={closeBeside}
          />
        ) : null}
      </div>
    </section>
  );
}
