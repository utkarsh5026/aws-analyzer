/**
 * The Agent page (#/agent): the agent of `AgentView().chat()` in a tab. Before the first question it's a plain start:
 * the model and what it reads, the question box, questions it answers well and the checks every service shares. Then
 * the conversation on the left, each answer read like a short memo, and its Sources on the right: every tool call
 * numbered as the answer cites it, a citation opening its source there. While a question runs, the left says what
 * it's doing now and the Sources fill in as each call starts and ends. The question box stays under the
 * conversation; while the agent works it's Stop. A question is a job on the server (server/agent_chat.py): its steps
 * come as 'step' events, the answer as a 'turn'. A page opened while a question runs follows that question from its
 * start. An address with a command (#/agent?command=slow&service=...&target=..., what a service's side opens) runs it
 * on that thing, or puts it in the box when it needs a thing it wasn't given, then goes back to #/agent so a reload
 * doesn't run it again; the scope stays for the commands typed after.
 */

import { Plus } from "lucide-preact";
import { useCallback, useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { AgentCommandInfo, AgentTurn, CommandScope, Suggestion } from "../../api/agent";
import {
  AGENT_PAGE,
  callsByRef,
  refAnchor,
  sourcesAbout,
  sourcesTurn,
  turnKey,
  type WorkItem,
  workCalls,
} from "../../lib/agent";
import { commandAsked, completed } from "../../lib/agentCommands";
import { currentRoute, hash } from "../../state";
import { GHOST, LOADING } from "../look";
import { Answered } from "./Answer";
import { AskNext, useFollowUps } from "./AskNext";
import { Composer } from "./Composer";
import { ModelPanel, ModelPill } from "./ModelPanel";
import { AgentMark, NOTE } from "./parts";
import { Start } from "./Start";
import { useConversation } from "./useConversation";
import { Plan, Sources } from "./Work";
import { Working } from "./Working";

const PAGE = "aa-agent tw:relative tw:flex tw:flex-col tw:min-h-[calc(100vh_-_160px)]";
const SPLIT = [
  "aa-ag-split tw:grid tw:grid-cols-[minmax(0,1fr)_380px] tw:gap-12 tw:w-full tw:max-w-[1240px] tw:mx-auto",
  "tw:flex-1 tw:[@media(max-width:1100px)]:grid-cols-[minmax(0,1fr)_320px] tw:[@media(max-width:1100px)]:gap-8",
].join(" ");
const TOP = "aa-ag-top tw:flex tw:items-center tw:gap-2.5 tw:pb-4 tw:mb-8 tw:border-b tw:border-line";
const ASIDE = [
  "aa-ag-sources tw:sticky tw:top-4 tw:self-start tw:max-h-[calc(100vh_-_96px)] tw:overflow-y-auto",
  "tw:pl-7 tw:border-l tw:border-line tw:[scrollbar-width:thin]",
].join(" ");
const DOCK = [
  "aa-ag-dock tw:sticky tw:bottom-0 tw:z-4 tw:mt-auto tw:pt-6 tw:pb-5",
  "tw:[background:linear-gradient(transparent,var(--page)_38%)]",
].join(" ");

/** The Sources column: the plan and the numbered tool calls of the question running, or of the answer picked. */
function SourcesColumn({
  title,
  about,
  plan,
  items,
  picked,
  onPick,
  live,
}: {
  title: string;
  about: string;
  plan: AgentTurn["plan"];
  items: WorkItem[];
  picked: number;
  onPick: (ref: number) => void;
  live: boolean;
}) {
  return (
    <aside class={ASIDE} aria-label="Sources">
      <header class="tw:flex tw:items-baseline tw:justify-between tw:gap-3 tw:mb-3">
        <h2 class="tw:m-0 tw:text-[.95rem] tw:font-semibold">{title}</h2>
        <span class="tw:text-muted tw:text-[.78rem] tw:[font-variant-numeric:tabular-nums]">{about}</span>
      </header>
      <Plan plan={plan} live={live} />
      {items.length ? (
        <Sources items={items} picked={picked} onPick={onPick} />
      ) : (
        <p class="tw:m-0 tw:text-muted tw:text-[.84rem]">
          {live ? "Each tool call it makes shows here as it starts." : "This answer didn't call any tools."}
        </p>
      )}
      {items.length && !live ? (
        <p class="tw:m-0 tw:mt-4 tw:text-muted tw:text-[.78rem] tw:leading-[1.5]">
          The numbers in the answer are these sources. Click one to see what it read and what it returned.
        </p>
      ) : null}
    </aside>
  );
}

/** What the empty box says: what to ask (or to set a model up first), and that / lists the commands. */
function placeholderFor(isReady: boolean, large: boolean): string {
  if (!isReady) return "Set up a model first";
  if (large) return "Which Lambda failed last night, and why? Or type / for a command";
  return "Ask a follow-up, or / for a command…";
}

export function AgentPage() {
  const conversation = useConversation();
  const { setup, problem, turns, fresh, asking, notes, shown, setShown } = conversation;
  const [picked, setPicked] = useState(0);
  const [modelOpen, setModelOpen] = useState(false);
  const [seed, setSeed] = useState<{ text: string; times: number }>();
  const [scope, setScope] = useState<CommandScope>();
  const end = useRef<HTMLDivElement>(null);

  const cite = useCallback((ref: number) => setPicked((now) => (now === ref ? 0 : ref)), []);

  useEffect(() => {
    if (setup) setModelOpen(!setup.model.ready);
  }, [Boolean(setup)]);

  useEffect(() => {
    if (asking) setPicked(0);
  }, [asking?.job]);

  useEffect(() => {
    if (asking || turns.length) end.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [turns.length, Boolean(asking)]);

  useEffect(() => {
    if (picked) document.getElementById(refAnchor(picked))?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [picked]);

  const calls = useMemo(() => callsByRef(turns, asking ? workCalls(asking.work) : []), [turns, asking]);
  const next = useFollowUps(turns, Boolean(asking));

  const ask = (question: string, on: CommandScope | undefined = scope) => {
    setModelOpen(false);
    return conversation.ask(question, on);
  };

  const startOver = async () => {
    await conversation.startOver();
    setPicked(0);
  };

  const pick = (suggestion: Suggestion) => {
    if (setup?.model.ready) ask(suggestion.question);
    else setSeed({ text: suggestion.question, times: (seed?.times ?? 0) + 1 });
  };

  const putInBox = (text: string) => setSeed((now) => ({ text, times: (now?.times ?? 0) + 1 }));

  const runCommand = (command: AgentCommandInfo) => {
    if (setup?.model.ready && command.target !== "required" && !asking) ask(`/${command.name}`);
    else putInBox(completed(command));
  };

  const route = currentRoute();
  useEffect(() => {
    if (!setup) return;
    const asked = commandAsked(route.args, setup.commands);
    if (!asked) return;
    const on = asked.scope.service ? asked.scope : undefined;
    setScope(on);
    if (asked.runNow && setup.model.ready && !asking) ask(asked.text, on);
    else putInBox(`${asked.text} `);
    location.replace(`#/${AGENT_PAGE}`);
  }, [setup, hash.value]);

  if (problem) return <p class={NOTE}>Couldn't open the agent: {problem}</p>;
  if (!setup) return <p class={LOADING}>Opening the agent…</p>;

  const isReady = setup.model.ready;
  const shownTurns = asking ? turns.filter((turn) => !turn.waiting.length) : turns;
  const panel = (
    <ModelPanel
      model={setup.model}
      onClose={() => setModelOpen(false)}
      onChanged={(changed) => {
        conversation.changed(changed);
        setModelOpen(!changed.model.ready);
      }}
    />
  );
  const pill = <ModelPill model={setup.model} onOpen={() => setModelOpen(true)} />;
  const composer = (large: boolean) => (
    <Composer
      large={large}
      busy={Boolean(asking)}
      disabled={!isReady}
      seed={seed}
      commands={setup.commands}
      scope={scope}
      onClearScope={() => setScope((now) => (now ? { ...now, target: "" } : now))}
      placeholder={placeholderFor(isReady, large)}
      onSend={ask}
      onStop={conversation.stop}
      followUps={large ? [] : next.questions}
      active={next.active}
      onActive={next.setActive}
    />
  );
  const noteLines = notes.map((note) => (
    <p key={note} class={NOTE}>
      {note}
    </p>
  ));

  if (!turns.length && !asking) {
    return (
      <div class={PAGE}>
        <Start
          setup={setup}
          composer={composer(true)}
          model={modelOpen ? null : pill}
          panel={modelOpen ? panel : null}
          onPick={pick}
          onCommand={runCommand}
        />
        <div class="tw:w-full tw:max-w-[760px] tw:mx-auto">{noteLines}</div>
      </div>
    );
  }

  const answered = sourcesTurn(shownTurns, picked, shown);
  const column = asking ? (
    <SourcesColumn
      title="Sources"
      about="reading…"
      plan={asking.work.plan}
      items={asking.work.items}
      picked={picked}
      onPick={cite}
      live
    />
  ) : answered ? (
    <SourcesColumn
      title={answered === shownTurns.at(-1) ? "Sources" : "Sources of an earlier answer"}
      about={sourcesAbout(answered)}
      plan={answered.plan}
      items={answered.calls.map((call) => ({ kind: "call" as const, call }))}
      picked={picked}
      onPick={cite}
      live={false}
    />
  ) : null;

  return (
    <div class={PAGE}>
      <div class={SPLIT}>
        <div class="tw:flex tw:flex-col tw:min-w-0">
          <div class={TOP}>
            <AgentMark size={24} />
            <span class="tw:font-semibold">Agent</span>
            <span class="tw:ml-auto tw:flex tw:items-center tw:gap-4">
              {modelOpen ? null : pill}
              <button type="button" class={GHOST} onClick={startOver} disabled={Boolean(asking)}>
                <Plus size={14} aria-hidden="true" /> New conversation
              </button>
            </span>
          </div>
          {modelOpen ? <div class="tw:mb-6">{panel}</div> : null}
          <div class="tw:flex tw:flex-col tw:gap-14">
            {shownTurns.map((turn) => (
              <Answered
                key={turnKey(turn)}
                turn={turn}
                calls={calls}
                picked={picked}
                onCite={cite}
                onSources={() => {
                  setPicked(0);
                  setShown(turnKey(turn));
                }}
                onChoose={conversation.choose}
                busy={Boolean(asking)}
                fresh={fresh.has(turnKey(turn))}
              />
            ))}
            {asking ? <Working work={asking.work} startedAt={asking.startedAt} /> : null}
            <AskNext
              questions={next.questions}
              active={next.active}
              disabled={!isReady}
              onPick={putInBox}
              onPoint={next.setActive}
            />
            {noteLines}
            <div ref={end} />
          </div>
          <div class={DOCK}>{composer(false)}</div>
        </div>
        {column}
      </div>
    </div>
  );
}
