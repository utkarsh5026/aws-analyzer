/**
 * The Ask drawer: the agent beside a thing's page (a Lambda function, a bucket, a folder or file in the S3 browser, a
 * knowledge base), what the notebook's ✦ Ask drawer is beside an explorer window. Its head says what the page shows
 * (lib/askFocus.ts's focus, read from the address: the function and its tab, the file open in Code, the run picked
 * in Logs), and each question goes with it, so "what does this do?" needs no name. Before the first question it
 * offers the questions worth asking about what's shown (the server's rules, no model call) and the agent's
 * ready-made checks on this thing (/explain, /explain-code, /why-failing...). Then the conversation, each answer
 * compact under the trail of its tool calls, a citation opening the call it cites there, and a link about this thing
 * opening its tab here, so the drawer
 * stays beside it. It's the Agent page's conversation (one per server): "Open in a tab" shows it there. Its left edge
 * drags to make it wider or narrower (arrow keys too, a double click puts the default back), and the width is kept.
 */

import { ArrowUpRight, Plus, X } from "lucide-preact";
import { useCallback, useEffect, useMemo, useRef, useState } from "preact/hooks";
import { sessions } from "../../agentSessions";
import { type AgentCommandInfo, type AskedFocus, readFocus } from "../../api/agent";
import { callsByRef, canRetry, turnKey, workCalls } from "../../lib/agent";
import { commandsFor } from "../../lib/agentCommands";
import { aboutThing, queueWords, sessionAbout, sessionAddress } from "../../lib/agentSessions";
import { checksFirst, isOnSamePage, type PageFocus } from "../../lib/askFocus";
import { clampAskWidth, KEY_STEP, widthAt } from "../../lib/askWidth";
import { askWidth, openAgent, openInNewTab, setAskWidth, toggleAsk } from "../../state";
import { LOADING } from "../look";
import { Answered } from "./Answer";
import { AskNext, useFollowUps } from "./AskNext";
import { Composer } from "./Composer";
import { NoAnswer } from "./NoAnswer";
import { OpenLink } from "./opening";
import { AgentMark, NOTE } from "./parts";
import { RunningNow } from "./RunningNow";
import { useConversation } from "./useConversation";
import { Working } from "./Working";

const DRAWER = [
  "aa-ask tw:sticky tw:top-[var(--bar)] tw:flex tw:flex-col tw:h-[calc(100vh_-_var(--bar))] tw:min-w-0 tw:border-l tw:border-l-line",
  "tw:bg-paper",
].join(" ");
const EDGE = [
  "aa-ask-edge tw:absolute tw:top-0 tw:-left-[5px] tw:z-5 tw:w-[10px] tw:h-full tw:cursor-col-resize tw:touch-none",
  "tw:after:content-[''] tw:after:absolute tw:after:top-0 tw:after:left-[4px] tw:after:w-[2px] tw:after:h-full",
  "tw:after:bg-transparent tw:after:transition-colors tw:hover:after:bg-accent tw:[&.aa-dragging]:after:bg-accent",
  "tw:focus-visible:after:bg-accent tw:[outline:none]",
].join(" ");
const HEAD = "aa-ask-head tw:flex tw:items-center tw:gap-2 tw:py-3 tw:px-4 tw:border-b tw:border-line";
const ICON_BUTTON = [
  "tw:grid tw:place-items-center tw:w-7 tw:h-7 tw:p-0 tw:rounded-md tw:border-0 tw:[background:none]",
  "tw:text-muted tw:cursor-pointer tw:hover:text-ink tw:hover:bg-paper-2 tw:disabled:opacity-40",
  "tw:disabled:cursor-default",
].join(" ");
const LOOKING = [
  "aa-ask-focus tw:flex tw:flex-wrap tw:items-center tw:gap-1.5 tw:py-2.5 tw:px-4 tw:border-b tw:border-line",
  "tw:text-[.8rem] tw:text-muted",
].join(" ");
const CHIP = [
  "aa-ask-chip tw:inline-flex tw:items-center tw:py-[1px] tw:px-2 tw:rounded-full tw:border tw:border-line-2",
  "tw:bg-surface tw:text-ink tw:max-w-[220px] tw:truncate tw:[.aa-ask-off_&]:opacity-45",
  "tw:[.aa-ask-off_&]:line-through",
].join(" ");
const BODY = [
  "aa-ask-body tw:flex-1 tw:min-h-0 tw:overflow-y-auto tw:py-5 tw:px-4 tw:[scrollbar-width:thin]",
  "tw:[&_.aa-ag-question]:text-[.94rem] tw:[&_.aa-ag-answer_.aa-md]:text-[.95rem]",
  "tw:[&_.aa-ag-reply]:grid-cols-[minmax(0,1fr)] tw:[&_.aa-ag-reply>.aa-ag-mark]:hidden",
  "tw:[&_.aa-ag-asked]:max-w-[92%] tw:[&_.aa-ag-fixes_ol]:px-3",
  "tw:[&_.aa-ag-detail]:grid-cols-[minmax(0,1fr)]",
  "tw:[&_.aa-ag-detail_dt]:-mb-1.5 tw:[&_.aa-ag-detail_dt]:text-[.74rem]",
  "tw:[&_.aa-ag-answer_.aa-md]:leading-[1.62] tw:[&_.aa-ag-finding]:grid-cols-[22px_minmax(0,1fr)]",
  "tw:[&_.aa-ag-finding_.aa-ag-open]:col-start-2 tw:[&_.aa-ag-finding_.aa-ag-open]:row-start-2",
  "tw:[&_.aa-ag-finding>div]:col-start-2 tw:[&_.aa-ag-finding>div]:col-end-3",
].join(" ");
const DOCK = "aa-ask-dock tw:py-3 tw:px-4 tw:border-t tw:border-line";
const GROUP = "tw:m-0 tw:mb-2 tw:text-muted tw:text-[.74rem] tw:font-semibold tw:uppercase tw:[letter-spacing:.05em]";
const ROW = [
  "aa-ask-row tw:flex tw:flex-col tw:items-start tw:gap-0.5 tw:w-full tw:py-2 tw:px-2.5 tw:rounded-lg tw:border-0",
  "tw:[background:none] tw:text-left tw:cursor-pointer tw:text-ink tw:hover:bg-surface tw:[font:inherit]",
  "tw:disabled:cursor-default tw:disabled:opacity-50",
].join(" ");
/** The focus as the server takes it: the page's, without the drawer's own words. */
function askedOf(focus: PageFocus): AskedFocus {
  return { service: focus.service, kind: focus.kind, region: focus.region, parts: focus.parts };
}

/** The drawer's head: its name, a new session about this thing (the one at work goes on), the session in the Agent tab,
 * and close. */
function Head({ session, onNew }: { session: string; onNew: () => void }) {
  return (
    <header class={HEAD}>
      <AgentMark size={22} />
      <span class="tw:font-semibold tw:text-[.95rem]">Ask the agent</span>
      <span class="tw:ml-auto tw:flex tw:items-center tw:gap-0.5">
        <button
          type="button"
          class={ICON_BUTTON}
          aria-label="New session"
          title="New session"
          onClick={onNew}
          disabled={!session}
        >
          <Plus size={16} aria-hidden="true" />
        </button>
        <button
          type="button"
          class={ICON_BUTTON}
          aria-label="Open it in the Agent tab"
          title="Open it in the Agent tab"
          onClick={() => openAgent(sessionAddress(session))}
        >
          <ArrowUpRight size={16} aria-hidden="true" />
        </button>
        <button type="button" class={ICON_BUTTON} aria-label="Close" title="Close" onClick={() => toggleAsk(false)}>
          <X size={16} aria-hidden="true" />
        </button>
      </span>
    </header>
  );
}

/** What the page shows, as chips, with a switch to ask without it. */
function Looking({ chips, isUsed, onUse }: { chips: string[]; isUsed: boolean; onUse: (used: boolean) => void }) {
  return (
    <div class={`${LOOKING}${isUsed ? "" : " aa-ask-off"}`}>
      <span>Looking at</span>
      {chips.map((chip) => (
        <span key={chip} class={CHIP} title={chip}>
          {chip}
        </span>
      ))}
      <label class="tw:ml-auto tw:inline-flex tw:items-center tw:gap-1 tw:cursor-pointer">
        <input type="checkbox" checked={isUsed} onChange={(event) => onUse(event.currentTarget.checked)} />
        send it
      </label>
    </div>
  );
}

/** The questions worth asking about what's shown (they change as the page does), each asked with a click. */
function OnScreen({
  questions,
  title,
  disabled,
  onAsk,
}: {
  questions: string[];
  title: string;
  disabled: boolean;
  onAsk: (question: string) => void;
}) {
  if (!questions.length) return null;
  return (
    <section class="aa-ask-questions">
      <h3 class={GROUP}>{title}</h3>
      {questions.map((question) => (
        <button key={question} type="button" class={ROW} disabled={disabled} onClick={() => onAsk(question)}>
          {question}
        </button>
      ))}
    </section>
  );
}

/** The agent's ready-made checks on this thing, the ones about what's shown first: a line each, run with a click. */
function Checks({
  checks,
  focus,
  disabled,
  onCheck,
}: {
  checks: AgentCommandInfo[];
  focus: PageFocus;
  disabled: boolean;
  onCheck: (command: AgentCommandInfo) => void;
}) {
  if (!checks.length) return null;
  return (
    <section class="aa-ask-checks">
      <h3 class={GROUP}>Ready-made checks on {focus.target}</h3>
      {checks.map((command) => (
        <button
          key={command.name}
          type="button"
          class={`${ROW} tw:flex-row tw:items-baseline tw:justify-between tw:gap-3 tw:py-1.5`}
          disabled={disabled}
          title={command.about}
          onClick={() => onCheck(command)}
        >
          <span>{command.title}</span>
          <code class="tw:text-muted tw:text-[.78rem]">/{command.name}</code>
        </button>
      ))}
    </section>
  );
}

/** How each arrow key moves the drawer's edge: left makes it wider, right narrower. */
const STEPS = new Map([
  ["ArrowLeft", KEY_STEP],
  ["ArrowRight", -KEY_STEP],
]);

/** The drawer's width as it's drawn now: the one dragged to, else what the CSS's default made it. */
function drawnWidth(edge: HTMLElement): number {
  return askWidth.value ?? edge.parentElement?.getBoundingClientRect().width ?? 0;
}

/**
 * The drawer's left edge, which drags it wider or narrower: the pointer held on it moves the edge, arrow keys move it
 * by KEY_STEP, and a double click (or Home) puts the default width back. While dragging, the page's text isn't
 * selected and the pointer stays a resize arrow wherever it goes.
 */
function Edge() {
  const [isDragging, setDragging] = useState(false);

  const start = (event: PointerEvent) => {
    if (event.button !== 0) return;
    const edge = event.currentTarget as HTMLElement;
    const rightEdge = edge.parentElement?.getBoundingClientRect().right ?? window.innerWidth;
    event.preventDefault();
    edge.setPointerCapture(event.pointerId);
    setDragging(true);
    document.documentElement.style.cursor = "col-resize";
    document.body.style.userSelect = "none";

    const move = (moved: PointerEvent) => setAskWidth(widthAt(moved.clientX, rightEdge, window.innerWidth));
    const stop = () => {
      edge.removeEventListener("pointermove", move);
      edge.removeEventListener("pointerup", stop);
      edge.removeEventListener("pointercancel", stop);
      document.documentElement.style.cursor = "";
      document.body.style.userSelect = "";
      setDragging(false);
    };
    edge.addEventListener("pointermove", move);
    edge.addEventListener("pointerup", stop);
    edge.addEventListener("pointercancel", stop);
  };

  const keys = (event: KeyboardEvent) => {
    const edge = event.currentTarget as HTMLElement;
    const step = STEPS.get(event.key);
    if (event.key === "Home") {
      event.preventDefault();
      setAskWidth(null);
      return;
    }
    if (step === undefined) return;
    event.preventDefault();
    setAskWidth(clampAskWidth(drawnWidth(edge) + step, window.innerWidth));
  };

  return (
    // biome-ignore lint/a11y/useSemanticElements: a focusable separator is the ARIA pattern for a pane's resize edge
    <div
      class={`${EDGE}${isDragging ? " aa-dragging" : ""}`}
      role="separator"
      aria-orientation="vertical"
      aria-label="Drag to resize the Ask drawer"
      aria-valuenow={askWidth.value ?? undefined}
      tabindex={0}
      title="Drag to resize · double-click for the default width"
      onPointerDown={start}
      onKeyDown={keys}
      onDblClick={() => setAskWidth(null)}
    />
  );
}

/** The questions worth asking about a focus, read from the server when it changes; [] until then. */
function useFocusQuestions(asked: AskedFocus): string[] {
  const [questions, setQuestions] = useState<string[]>([]);
  const key = JSON.stringify(asked);
  useEffect(() => {
    let isCurrent = true;
    readFocus(asked)
      .then((read) => {
        if (isCurrent) setQuestions(read.questions);
      })
      .catch(() => {
        if (isCurrent) setQuestions([]);
      });
    return () => {
      isCurrent = false;
    };
  }, [key]);
  return questions;
}

/**
 * The session the drawer shows for the thing on the page: the one started or left there, else the newest about it. ''
 * is a new one, which New session (`choose("")`) asks for.
 */
function useSessionAbout(about: string): [string, (id: string) => void] {
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const listed = sessions.value ?? [];
  const own = chosen[about];
  const isThere = own === "" || listed.some((session) => session.id === own);
  const choose = (id: string) => setChosen((now) => ({ ...now, [about]: id }));
  return [own !== undefined && isThere ? own : sessionAbout(listed, about), choose];
}

/** The drawer, once it's known which sessions there are, so it opens on the right one. */
export function AskDrawer({ focus }: { focus: PageFocus }) {
  if (sessions.value === null) {
    return (
      <aside class={DRAWER} aria-label="Ask the agent">
        <p class={LOADING}>Opening the agent…</p>
      </aside>
    );
  }
  return <Drawer focus={focus} />;
}

function Drawer({ focus }: { focus: PageFocus }) {
  const about = aboutThing(focus.service, focus.target);
  const [session, setSession] = useSessionAbout(about);
  const conversation = useConversation(session, about, (line) => setSession(line.id));
  const { setup, problem, turns, fresh, asking, watched, notes, unanswered } = conversation;
  const ahead = sessions.value?.find((each) => each.id === session)?.ahead ?? 0;
  const [picked, setPicked] = useState(0);
  const [isFocusUsed, setFocusUsed] = useState(true);
  const end = useRef<HTMLDivElement>(null);
  const asked = useMemo(() => askedOf(focus), [JSON.stringify(focus)]);
  const questions = useFocusQuestions(asked);

  const cite = useCallback((ref: number) => setPicked((now) => (now === ref ? 0 : ref)), []);
  const open = useCallback(
    (address: string) => {
      if (isOnSamePage(focus, address)) location.hash = address;
      else openInNewTab(address);
    },
    [focus.service, focus.target],
  );

  useEffect(() => {
    if (asking || turns.length) end.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [session, turns.length, Boolean(asking)]);

  const calls = useMemo(() => callsByRef(turns, asking ? workCalls(asking.work) : []), [turns, asking]);
  const next = useFollowUps(turns, Boolean(asking));
  const [seed, setSeed] = useState<{ text: string; times: number }>();
  const putInBox = (text: string) => setSeed((now) => ({ text, times: (now?.times ?? 0) + 1 }));
  const scope = { service: focus.service, target: focus.target };
  const ask = (question: string) => {
    setPicked(0);
    conversation.ask(question, scope, isFocusUsed ? asked : undefined);
  };
  const isReady = Boolean(setup?.model.ready);
  const checks = checksFirst(commandsFor(setup?.commands ?? [], focus.service), focus);
  const shownTurns = asking ? turns.filter((turn) => !turn.waiting.length) : turns;
  const chips = focus.parts.map((part) => part.text);

  const body = () => {
    if (problem) return <p class={NOTE}>Couldn't open the agent: {problem}</p>;
    if (!setup || conversation.isOpening) return <p class={LOADING}>Opening the agent…</p>;
    return (
      <div class="tw:flex tw:flex-col tw:gap-10">
        {isReady ? null : (
          <p class={NOTE}>
            The agent has no model to answer with yet.{" "}
            <button
              type="button"
              class="tw:p-0 tw:border-0 tw:[background:none] tw:text-accent-deep tw:underline tw:cursor-pointer"
              onClick={() => openAgent(sessionAddress(""))}
            >
              Set one up in the Agent tab
            </button>
          </p>
        )}
        {!shownTurns.length && !asking && !unanswered ? (
          <>
            <OnScreen questions={questions} title="Ask about what's on screen" disabled={!isReady} onAsk={ask} />
            <Checks checks={checks} focus={focus} disabled={!isReady} onCheck={(command) => ask(`/${command.name}`)} />
          </>
        ) : null}
        {shownTurns.map((turn) => (
          <Answered
            key={turnKey(turn)}
            turn={turn}
            calls={calls}
            watched={watched.get(turnKey(turn))}
            picked={picked}
            onCite={cite}
            onChoose={conversation.choose}
            busy={Boolean(asking)}
            fresh={fresh.has(turnKey(turn))}
            onRetry={!asking && canRetry(turn, turns) ? () => ask(turn.question) : undefined}
          />
        ))}
        {asking ? (
          <Working
            work={asking.work}
            startedAt={asking.startedAt}
            waiting={asking.isQueued ? queueWords(ahead) : ""}
            focus={isFocusUsed ? chips : []}
            picked={picked}
            onPick={cite}
          />
        ) : null}
        {unanswered ? <NoAnswer unanswered={unanswered} onRetry={() => ask(unanswered.question)} /> : null}
        <AskNext
          questions={next.questions}
          active={next.active}
          disabled={!isReady}
          compact
          onPick={putInBox}
          onPoint={next.setActive}
        />
        {shownTurns.length && !asking && !next.questions.length ? (
          <OnScreen questions={questions} title="Ask next about what's on screen" disabled={!isReady} onAsk={ask} />
        ) : null}
        {notes.map((note) => (
          <p key={note} class={NOTE}>
            {note}
          </p>
        ))}
        <div ref={end} />
      </div>
    );
  };

  return (
    <aside class={DRAWER} aria-label="Ask the agent">
      <Edge />
      <Head session={session} onNew={() => setSession("")} />
      <Looking chips={chips} isUsed={isFocusUsed} onUse={setFocusUsed} />
      <div class={BODY}>
        <OpenLink.Provider value={open}>{body()}</OpenLink.Provider>
      </div>
      <div class={DOCK}>
        <RunningNow session={session} items={asking?.work.items ?? []} />
        <Composer
          key={`${about}|${session}`}
          busy={Boolean(asking)}
          disabled={!isReady}
          commands={setup?.commands ?? []}
          scope={scope}
          placeholder={isReady ? `Ask about ${focus.title}, or / for a check` : "Set up a model first"}
          onSend={ask}
          onStop={conversation.stop}
          seed={seed}
          followUps={next.questions}
          active={next.active}
          onActive={next.setActive}
        />
      </div>
    </aside>
  );
}
