/**
 * The Agent page (#/agent): the agent of `AgentView().chat()` in a tab, drawn as its notebook chat window is. Before
 * the first question it's a plain start: the model and what it reads, the question box, questions it answers well and
 * the checks every service shares. Then the conversation in one column: each question in a bubble on the right, and
 * beside the agent's mark its work as it happened (its thoughts, and each tool call as code with the badges of the
 * services it reads and what it found), folded once it has answered, then the answer, whose [n] citations open the
 * call they cite in that work. The question box stays under the conversation; while the agent works it's Stop. A question is a job on the server (server/agent_chat.py): its steps
 * come as 'step' events, the answer as a 'turn'. A page opened while a question runs follows that question from its
 * start. An address with a command (#/agent?command=slow&service=...&target=..., what a service's side opens) runs it
 * on that thing, or puts it in the box when it needs a thing it wasn't given, then goes back to #/agent so a reload
 * doesn't run it again; the scope stays for the commands typed after.
 */

import { Plus, ShieldCheck } from "lucide-preact";
import { useCallback, useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { AgentCommandInfo, AgentSetup, CommandScope, Suggestion } from "../../api/agent";
import { AGENT_PAGE, callsByRef, canRetry, turnKey, workCalls } from "../../lib/agent";
import { commandAsked, completed } from "../../lib/agentCommands";
import { currentRoute, hash } from "../../state";
import { GHOST, LOADING } from "../look";
import { Answered } from "./Answer";
import { AskNext, useFollowUps } from "./AskNext";
import { Composer } from "./Composer";
import { ModelPanel, ModelPill } from "./ModelPanel";
import { AgentMark, NOTE, ServiceBadges } from "./parts";
import { Start } from "./Start";
import { useConversation } from "./useConversation";
import { Working } from "./Working";

const PAGE = "aa-agent tw:relative tw:flex tw:flex-col tw:min-h-[calc(100vh_-_160px)]";
const COLUMN = "aa-ag-column tw:flex tw:flex-col tw:flex-1 tw:min-w-0 tw:w-full tw:max-w-[880px] tw:mx-auto";
const TOP = [
  "aa-ag-top tw:sticky tw:top-0 tw:z-4 tw:flex tw:items-center tw:gap-2.5 tw:py-3 tw:mb-8 tw:border-b tw:border-line",
  "tw:bg-page tw:whitespace-nowrap tw:[&_.aa-ag-model>span]:truncate tw:[&_.aa-ag-model>span]:max-w-[280px]",
  "tw:[&_.aa-ag-model]:min-w-0",
].join(" ");
const READ_ONLY = [
  "aa-ag-readonly tw:inline-flex tw:items-center tw:gap-1 tw:py-px tw:px-2 tw:rounded-full tw:text-ok",
  "tw:text-[.74rem] tw:font-medium tw:bg-[color-mix(in_srgb,var(--ok)_10%,var(--surface))]",
].join(" ");
const DOCK = [
  "aa-ag-dock tw:sticky tw:bottom-0 tw:z-4 tw:mt-auto tw:pt-6 tw:pb-5",
  "tw:[background:linear-gradient(transparent,var(--page)_38%)]",
].join(" ");

/** What the agent reads, as the badges of every service its toolkits read, and that it only reads. */
function Reads({ setup }: { setup: AgentSetup }) {
  const services = setup.toolkits.flatMap((toolkit) => toolkit.services);
  return (
    <span class="tw:inline-flex tw:items-center tw:gap-2.5">
      <ServiceBadges codes={services} size={17} />
      <span class={READ_ONLY} title="Every AWS call goes through a guard that refuses anything but reads">
        <ShieldCheck size={12} aria-hidden="true" /> read-only
      </span>
    </span>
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
  const { setup, problem, turns, fresh, asking, watched, notes } = conversation;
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

  return (
    <div class={PAGE}>
      <div class={COLUMN}>
        <div class={TOP}>
          <AgentMark size={26} />
          <span class="tw:font-semibold">Agent</span>
          <Reads setup={setup} />
          <span class="tw:ml-auto tw:flex tw:items-center tw:gap-4 tw:min-w-0">
            {modelOpen ? null : pill}
            <button type="button" class={GHOST} onClick={startOver} disabled={Boolean(asking)}>
              <Plus size={14} aria-hidden="true" /> New conversation
            </button>
          </span>
        </div>
        {modelOpen ? <div class="tw:mb-6">{panel}</div> : null}
        <div class="tw:flex tw:flex-col tw:gap-12">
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
          {asking ? <Working work={asking.work} startedAt={asking.startedAt} picked={picked} onPick={cite} /> : null}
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
    </div>
  );
}
