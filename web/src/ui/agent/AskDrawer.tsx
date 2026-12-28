/**
 * The agent's panel, beside every page about a thing or a list of them (a Lambda function, a table, the queues, a folder
 * in the S3 browser): the page moves over for it, so nothing is covered. Its head names what the page shows
 * (lib/askFocus.ts's focus, read from the address: the thing, and the tab it's on). Before the first question it says in
 * a sentence what's on screen (the page's own verdict, onScreen.ts), offers up to three questions about it (the server's
 * rules, no model call), then the ready-made checks behind a / and the last thing asked here. What a question goes with
 * is in the box as tags: what the address says is picked, and the rows pointed at (AskPointer.tsx), each left out with
 * its ✕. A citation opens the call it cites and lights its rows on the page. Then the conversation, a link about this
 * thing opening its tab here, so the panel stays beside it. It's one session per thing, the same as the Agent page's:
 * "Open in the Agent tab" shows it there. Its left edge
 * drags to make it wider or narrower (arrow keys too, a double click puts the default back), and the width is kept.
 * The full-window code editor covers the page and has the same conversation in it (ui/lambda/ask/), so App leaves the
 * panel out while it's open.
 */

import { ArrowRight, Crosshair, History, Maximize2, Plus, X } from "lucide-preact";
import { useCallback, useEffect, useMemo, useState } from "preact/hooks";
import { sessions } from "../../agentSessions";
import { type AgentCall, type AskedFocus, readFocus, type SessionLine } from "../../api/agent";
import { commandsFor, startingCommands } from "../../lib/agentCommands";
import { sessionAbout, sessionAddress } from "../../lib/agentSessions";
import {
  aboutFocus,
  checksFirst,
  type FocusPart,
  isOnSamePage,
  type PageFocus,
  partId,
  partsAsked,
  tagsOf,
  whereOf,
  withShown,
} from "../../lib/askFocus";
import { clampAskWidth } from "../../lib/askWidth";
import { moodOfTone } from "../../lib/nim";
import { type Says, thingsCited } from "../../lib/onScreen";
import { askWidth, catalog, handedToAgent, openAgent, openInNewTab, setAskWidth, toggleAsk } from "../../state";
import { ServiceIcon } from "../bits";
import { Icon } from "../Icon";
import { LOADING } from "../look";
import { useFollowUps } from "./AskNext";
import { AskPointer, thingsOnPage } from "./AskPointer";
import { Composer } from "./Composer";
import { boxFocus, isPointing, litThings, pageSays, pointedAt, shownThing } from "./onScreen";
import { OpenLink } from "./opening";
import { PanelEdge } from "./PanelEdge";
import { AgentMark, NARROW_ANSWERS } from "./parts";
import { RunningNow } from "./RunningNow";
import { Talk } from "./Talk";
import { useConversation } from "./useConversation";

const DRAWER = [
  "aa-ask tw:sticky tw:top-[var(--bar)] tw:flex tw:flex-col tw:h-[calc(100vh_-_var(--bar))] tw:min-w-0 tw:border-l tw:border-l-line",
  "tw:bg-surface",
].join(" ");
const HEAD = [
  "aa-ask-head tw:flex tw:flex-none tw:items-center tw:gap-2 tw:h-13 tw:pl-4.5 tw:pr-2.5 tw:border-b tw:border-line",
  "tw:text-[.92rem] tw:whitespace-nowrap",
].join(" ");
const ICON_BUTTON = [
  "tw:grid tw:place-items-center tw:w-7.5 tw:h-7.5 tw:p-0 tw:rounded-md tw:border-0 tw:[background:none]",
  "tw:text-muted tw:cursor-pointer tw:hover:text-ink tw:hover:bg-paper-2 tw:disabled:opacity-40",
  "tw:disabled:cursor-default tw:[&.aa-on]:text-ink tw:[&.aa-on]:bg-paper-2",
].join(" ");
const BODY = [
  "aa-ask-body tw:flex-1 tw:min-h-0 tw:overflow-y-auto tw:py-5 tw:px-4.5 tw:[scrollbar-width:thin]",
  "tw:[&_.aa-ag-cite.aa-picked]:bg-[#ffb31a] tw:[&_.aa-ag-cite.aa-picked]:text-[#14201c]",
  NARROW_ANSWERS,
].join(" ");
const DOCK = "aa-ask-dock tw:pt-2 tw:pb-3.5 tw:px-3.5";
const ROWS = "tw:m-0 tw:p-0 tw:border-t tw:border-line";
const ROW = [
  "aa-ask-row tw:flex tw:items-center tw:gap-2.5 tw:w-full tw:py-3 tw:px-0.5 tw:border-0 tw:border-b tw:border-solid",
  "tw:border-line tw:[background:none] tw:text-left tw:cursor-pointer tw:text-ink tw:[&:is(html_*)]:font-sans",
  "tw:[&:is(html_*)]:text-[.92rem] tw:[&:is(html_*)]:leading-snug tw:[&_svg]:flex-none tw:[&_svg]:ml-auto",
  "tw:[&_svg]:text-muted tw:[&_svg]:[transition:translate_.15s_ease] tw:hover:[&_svg]:translate-x-0.5",
  "tw:hover:[&_svg]:text-ink tw:disabled:cursor-default tw:disabled:opacity-50",
  "tw:motion-reduce:[&_svg]:[transition:none]",
].join(" ");
const QUIET_BUTTON = [
  "tw:inline-flex tw:items-center tw:gap-1.5 tw:p-0 tw:border-0 tw:[background:none] tw:text-muted tw:cursor-pointer",
  "tw:[&:is(html_*)]:font-sans tw:[&:is(html_*)]:text-[.82rem] tw:text-left tw:hover:text-ink",
  "tw:disabled:cursor-default tw:disabled:opacity-50 tw:[&.aa-on]:text-ink tw:[&.aa-on]:font-medium",
].join(" ");
const KEY = [
  "tw:inline-grid tw:place-items-center tw:min-w-4.5 tw:h-4.5 tw:rounded tw:border tw:border-solid tw:border-line-2",
  "tw:bg-paper tw:text-ink tw:font-mono tw:text-[.72rem]",
].join(" ");
const TAG = [
  "aa-ask-tag tw:inline-flex tw:items-center tw:gap-1.5 tw:h-6.5 tw:max-w-full tw:pl-2.5 tw:pr-1 tw:rounded-md",
  "tw:bg-paper-2 tw:text-[.8rem]",
].join(" ");
const TAG_OUT = [
  "tw:grid tw:flex-none tw:place-items-center tw:w-4.5 tw:h-4.5 tw:p-0 tw:border-0 tw:rounded tw:[background:none]",
  "tw:text-muted tw:cursor-pointer tw:hover:text-ink",
].join(" ");
const EARLIER_SHOWN = 6;

/** The focus as the server takes it: the page's, without the panel's own words. */
export function askedOf(focus: PageFocus): AskedFocus {
  return { service: focus.service, kind: focus.kind, region: focus.region, parts: focus.parts };
}

interface HeadProps {
  focus: PageFocus;
  session: string;
  hasEarlier: boolean;
  isEarlierShown: boolean;
  onEarlier: () => void;
  onNew: () => void;
}

/** What the panel is about, and its tools: what was asked here before, a new session (the one at work goes on), the
 * session in the Agent tab, and close. */
function Head({ focus, session, hasEarlier, isEarlierShown, onEarlier, onNew }: HeadProps) {
  const service = catalog.value?.services.find((each) => each.key === focus.service);
  const where = whereOf(focus) || (focus.target ? "" : (service?.title ?? ""));
  return (
    <header class={HEAD}>
      {service ? <ServiceIcon service={service} /> : null}
      <b class="aa-ask-name tw:font-semibold tw:truncate" title={focus.title}>
        {focus.title}
      </b>
      <span class="aa-ask-where tw:text-muted tw:truncate tw:flex-[0_100_auto] tw:min-w-0">{where}</span>
      <span class="tw:ml-auto tw:flex tw:flex-none tw:items-center">
        {hasEarlier ? (
          <button
            type="button"
            class={`${ICON_BUTTON}${isEarlierShown ? " aa-on" : ""}`}
            aria-label="Asked here before"
            title="Asked here before"
            aria-expanded={isEarlierShown}
            onClick={onEarlier}
          >
            <Icon of={History} size={16} />
          </button>
        ) : null}
        <button
          type="button"
          class={ICON_BUTTON}
          aria-label="New session"
          title="New session"
          onClick={onNew}
          disabled={!session}
        >
          <Icon of={Plus} size={16} />
        </button>
        <button
          type="button"
          class={ICON_BUTTON}
          aria-label="Open it in the Agent tab"
          title="Open it in the Agent tab"
          onClick={() => openAgent(sessionAddress(session))}
        >
          <Icon of={Maximize2} size={15} />
        </button>
        <button type="button" class={ICON_BUTTON} aria-label="Close" title="Close" onClick={() => toggleAsk(false)}>
          <Icon of={X} size={16} />
        </button>
      </span>
    </header>
  );
}

/** The sessions about this thing, newest first, each opened here with a click. */
function Earlier({ lines, shown, onOpen }: { lines: SessionLine[]; shown: string; onOpen: (id: string) => void }) {
  return (
    <nav class="aa-ask-earlier tw:mb-6" aria-label="Asked here before">
      <div class={ROWS}>
        {lines.slice(0, EARLIER_SHOWN).map((line) => (
          <button
            key={line.id}
            type="button"
            class={ROW}
            aria-current={line.id === shown}
            onClick={() => onOpen(line.id)}
          >
            <span class="tw:truncate">{line.title}</span>
            <Icon of={ArrowRight} size={15} />
          </button>
        ))}
      </div>
    </nav>
  );
}

/** Nim, and what's on screen in a sentence: the page's own words, else what can be asked. */
function OnScreen({ says, title, isReadable }: { says: Says | null; title: string; isReadable: boolean }) {
  return (
    <div class="aa-ask-says tw:flex tw:items-start tw:gap-3.5">
      <AgentMark size={38} mood={moodOfTone(says?.tone ?? "")} />
      <div class="tw:min-w-0 tw:pt-1">
        <p class="tw:m-0 tw:text-[1.02rem] tw:font-medium tw:leading-[1.45] tw:[overflow-wrap:anywhere]">
          {says?.text || `What do you want to know about ${title}?`}
        </p>
        {isReadable ? null : (
          <p class="aa-ask-limits tw:m-0 tw:mt-1.5 tw:text-[.84rem] tw:text-muted">
            The agent has no tools for this service, so it goes by what this page says.
          </p>
        )}
      </div>
    </div>
  );
}

/** Questions as rows, each asked with a click. */
function Questions({
  questions,
  disabled,
  onAsk,
}: {
  questions: string[];
  disabled: boolean;
  onAsk: (question: string) => void;
}) {
  if (!questions.length) return null;
  return (
    <div class={`aa-ask-questions tw:mt-5 ${ROWS}`}>
      {questions.map((question) => (
        <button key={question} type="button" class={ROW} disabled={disabled} onClick={() => onAsk(question)}>
          {question}
          <Icon of={ArrowRight} size={15} />
        </button>
      ))}
    </div>
  );
}

interface TagsProps {
  tags: { part: FocusPart; onDrop: () => void }[];
}

/** What the next question goes with, each left out with its ✕. */
function Tags({ tags }: TagsProps) {
  if (!tags.length) return null;
  return (
    <span class="aa-ask-tags tw:flex tw:flex-wrap tw:gap-1.5">
      {tags.map(({ part, onDrop }) => (
        <span key={`${partId(part)}|${part.text}`} class={TAG} title={part.value}>
          <span class="tw:truncate">{part.text}</span>
          <button type="button" class={TAG_OUT} aria-label={`Leave out ${part.text}`} onClick={onDrop}>
            <Icon of={X} size={12} />
          </button>
        </span>
      ))}
    </span>
  );
}

/** The page's tags without the ones left out, then the rows pointed at. */
function useTags(focus: PageFocus, about: string) {
  const [leftOut, setLeftOut] = useState<Set<string>>(new Set());
  useEffect(() => {
    setLeftOut(new Set());
    pointedAt.value = [];
  }, [about]);
  const added = pointedAt.value.map(({ part }) => part);
  const fromPage = tagsOf(focus).filter((part) => !leftOut.has(partId(part)));
  const ids = new Set(fromPage.map(partId));
  const pointed = pointedAt.value.filter(({ part }) => !ids.has(partId(part)));
  const tags = [
    ...fromPage.map((part) => ({ part, onDrop: () => setLeftOut(new Set([...leftOut, partId(part)])) })),
    ...pointed.map((thing) => ({
      part: thing.part,
      onDrop: () => {
        pointedAt.value = pointedAt.value.filter((each) => each !== thing);
      },
    })),
  ];
  return { tags, parts: partsAsked(focus, leftOut, added) };
}

interface FocusAnswer {
  questions: string[];
  /** Whether the agent has tools that read the page's service. */
  reads: boolean;
}

/** The questions worth asking about a focus and whether the agent can look it up, read when it changes. */
function useFocusQuestions(asked: AskedFocus): FocusAnswer {
  const [answer, setAnswer] = useState<FocusAnswer>({ questions: [], reads: true });
  const key = JSON.stringify(asked);
  useEffect(() => {
    let isCurrent = true;
    readFocus(asked)
      .then((read) => {
        if (isCurrent) setAnswer({ questions: read.questions, reads: read.reads });
      })
      .catch(() => {
        if (isCurrent) setAnswer({ questions: [], reads: true });
      });
    return () => {
      isCurrent = false;
    };
  }, [key]);
  return answer;
}

/**
 * The session the drawer shows for the thing on the page: the one started or left there, else the newest about it. ''
 * is a new one, which New session (`choose("")`) asks for.
 */
export function useSessionAbout(about: string): [string, (id: string) => void] {
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const listed = sessions.value ?? [];
  const own = chosen[about];
  const isThere = own === "" || listed.some((session) => session.id === own);
  const choose = (id: string) => setChosen((now) => ({ ...now, [about]: id }));
  return [own !== undefined && isThere ? own : sessionAbout(listed, about), choose];
}

/** The panel, once it's known which sessions there are, so it opens on the right one. */
export function AskDrawer({ focus }: { focus: PageFocus }) {
  if (sessions.value === null) {
    return (
      <aside class={DRAWER} aria-label="Ask the agent">
        <p class={LOADING}>Opening the agent…</p>
      </aside>
    );
  }
  return (
    <>
      <Drawer focus={focus} />
      <AskPointer />
    </>
  );
}

/** A list's title inside a sentence: 'State machines' -> 'state machines', but 'VPCs' and 'APIs' as they are. */
function lowered(title: string): string {
  return /^[A-Z][a-z]/.test(title) ? `${title[0]?.toLowerCase()}${title.slice(1)}` : title;
}

/** Lights the rows on the page that the call a citation opens is about. */
function light(call: AgentCall | null) {
  const things = call ? thingsCited(call, thingsOnPage()) : [];
  if (things.length || litThings.value.length) litThings.value = things;
}

function Drawer({ focus: addressed }: { focus: PageFocus }) {
  const focus = withShown(addressed, shownThing());
  const about = aboutFocus(focus);
  const [session, setSession] = useSessionAbout(about);
  const conversation = useConversation(session, about, (line) => setSession(line.id));
  const { setup, turns, asking } = conversation;
  const ahead = sessions.value?.find((each) => each.id === session)?.ahead ?? 0;
  const [isEarlierShown, setEarlierShown] = useState(false);
  const earlier = (sessions.value ?? []).filter((each) => each.about === about);
  const { tags, parts } = useTags(focus, about);
  const says = pageSays();
  const asked = useMemo(
    () => ({
      ...askedOf(focus),
      parts,
      says: [says?.text, says?.more].filter(Boolean).join(" "),
      tone: says?.tone ?? "",
    }),
    [JSON.stringify([focus, parts, says])],
  );
  const { questions, reads } = useFocusQuestions(asked);
  useEffect(() => setEarlierShown(false), [about]);

  const open = useCallback(
    (address: string) => {
      if (isOnSamePage(focus, address)) location.hash = address;
      else openInNewTab(address);
    },
    [focus.service, focus.target],
  );

  const next = useFollowUps(turns, Boolean(asking));
  const [seed, setSeed] = useState<{ text: string; times: number }>();
  const putInBox = (text: string) => setSeed((now) => ({ text, times: (now?.times ?? 0) + 1 }));
  const [picked] = pointedAt.value;
  const target = focus.target || (pointedAt.value.length === 1 ? (picked?.part.value ?? "") : "");
  const name = focus.target ? focus.title : `your ${lowered(focus.title)}`;
  const scope = { service: focus.service, target };
  const ask = (question: string) => {
    conversation.ask(question, scope, asked);
    pointedAt.value = [];
  };
  const isReady = Boolean(setup?.model.ready);
  const own = commandsFor(startingCommands(setup?.commands ?? []), focus.service);
  const checks = own.filter((command) => target || command.target !== "required");
  const openSession = (id: string) => {
    setSession(id);
    setEarlierShown(false);
  };
  const handed = handedToAgent.value;
  useEffect(() => {
    if (!handed || !setup) return;
    if (session) {
      setSession("");
      return;
    }
    handedToAgent.value = "";
    if (isReady) ask(handed);
    else putInBox(handed);
  }, [handed, session, setup]);
  const last = earlier.find((each) => each.id !== session);

  return (
    <aside class={DRAWER} aria-label="Ask the agent">
      <PanelEdge
        label="Drag to resize the agent's panel"
        width={askWidth.value}
        clamp={clampAskWidth}
        onWidth={setAskWidth}
      />
      <Head
        focus={focus}
        session={session}
        hasEarlier={earlier.length > 0}
        isEarlierShown={isEarlierShown}
        onEarlier={() => setEarlierShown(!isEarlierShown)}
        onNew={() => openSession("")}
      />
      <div class={BODY}>
        {isEarlierShown ? <Earlier lines={earlier} shown={session} onOpen={openSession} /> : null}
        <OpenLink.Provider value={open}>
          <Talk
            key={session}
            conversation={conversation}
            ahead={ahead}
            ask={ask}
            chips={parts.map((part) => part.text)}
            next={next}
            onPutInBox={putInBox}
            onCite={light}
            start={
              <div>
                <OnScreen says={says} title={name} isReadable={reads} />
                <Questions questions={questions} disabled={!isReady} onAsk={ask} />
                {checks.length ? (
                  <button
                    type="button"
                    class={`aa-ask-checks tw:mt-4 ${QUIET_BUTTON}`}
                    disabled={!isReady}
                    onClick={() => putInBox("/")}
                  >
                    <kbd class={KEY}>/</kbd>
                    {`${checks.length} ready-made ${checks.length === 1 ? "check" : "checks"} on ${target || name}`}
                  </button>
                ) : null}
                {last && !isEarlierShown ? (
                  <p class="aa-ask-last tw:m-0 tw:mt-8 tw:text-muted tw:text-[.82rem] tw:truncate">
                    {"Earlier: "}
                    <button
                      type="button"
                      class={`${QUIET_BUTTON} tw:[&:is(html_*)]:text-ink tw:underline tw:decoration-line-2 tw:underline-offset-3`}
                      onClick={() => openSession(last.id)}
                    >
                      {last.title}
                    </button>
                  </p>
                ) : null}
              </div>
            }
            more={<Questions questions={questions} disabled={!isReady} onAsk={ask} />}
          />
        </OpenLink.Provider>
      </div>
      <div class={DOCK}>
        <RunningNow session={session} items={asking?.work.items ?? []} />
        <Composer
          key={`${about}|${session}`}
          busy={Boolean(asking)}
          disabled={!isReady}
          commands={checksFirst(setup?.commands ?? [], focus)}
          scope={scope}
          placeholder={isReady ? (turns.length ? "Ask a follow-up" : `Ask about ${name}`) : "Set up a model first"}
          onSend={ask}
          onStop={conversation.stop}
          seed={seed}
          focusTimes={boxFocus.value}
          followUps={next.questions}
          active={next.active}
          onActive={next.setActive}
          lead={tags.length ? <Tags tags={tags} /> : undefined}
          tools={
            <button
              type="button"
              class={`aa-ask-pointing ${QUIET_BUTTON}${isPointing.value ? " aa-on" : ""}`}
              aria-pressed={isPointing.value}
              disabled={!isReady}
              onClick={() => {
                isPointing.value = !isPointing.value;
              }}
            >
              <Icon of={Crosshair} size={15} />
              {isPointing.value ? "Click a row on the page, or Esc" : "Point at something"}
            </button>
          }
        />
      </div>
    </aside>
  );
}
