/**
 * The Agent page (#/agent): the agent of `AgentView().chat()` in a tab. Before the first question it's the hero (the
 * services it reads circling its mark, the question box, questions to start from); then the conversation, each answer
 * with its citations, findings and the work behind it, and the question being worked on drawn live: what it's doing
 * now under a light running round the card, its plan ticking itself off and each tool call joining the timeline as it
 * starts. The question box stays under the conversation; while the agent works it's Stop. A question is a job on the
 * server (server/agent_chat.py): its steps come as 'step' events, the answer as a 'turn'. A page opened while a question
 * runs follows that question from its start. An address with a command (#/agent?command=slow&service=...&target=...,
 * what a service's side opens) runs it on that thing, or puts it in the box when it needs a thing it wasn't given,
 * then goes back to #/agent so a reload doesn't run it again; the scope stays for the commands typed after.
 */

import { Plus } from "lucide-preact";
import { useCallback, useEffect, useMemo, useRef, useState } from "preact/hooks";
import {
  type AgentCommandInfo,
  type AgentSetup,
  type AgentStep,
  type AgentTurn,
  askAgent,
  type CommandScope,
  newConversation,
  readSetup,
  resumeAgent,
  type Suggestion,
} from "../../api/agent";
import { stopQuestion } from "../../api/chat";
import { type Following, followJobEvents } from "../../api/events";
import {
  AGENT_PAGE,
  applyStep,
  callsByRef,
  planProgress,
  seconds,
  startWork,
  type Work,
  workCalls,
} from "../../lib/agent";
import { commandAsked, completed, isCommandText } from "../../lib/agentCommands";
import { currentRoute, hash } from "../../state";
import { GHOST, LOADING, SHINE } from "../look";
import { Answered, QUESTION } from "./Answer";
import { Composer } from "./Composer";
import { Hero } from "./Hero";
import { ModelPanel, ModelPill } from "./ModelPanel";
import { AgentMark } from "./parts";
import { Plan, Steps } from "./Work";

const LIGHT_MS = 2400;
const TICK_MS = 1000;
const MS_PER_SECOND = 1000;

const PAGE = "aa-agent tw:relative tw:flex tw:flex-col tw:min-h-[calc(100vh_-_160px)]";
const COLUMN = "tw:w-full tw:max-w-[880px] tw:mx-auto";
const TOP = [
  "aa-ag-top tw:flex tw:items-center tw:gap-3 tw:pb-4 tw:mb-5 tw:border-b tw:border-line",
  "tw:[animation:aa-rise_.35s_ease_both] tw:motion-reduce:[animation:none]",
].join(" ");
const WORKING = [
  "aa-ag-working tw:flex tw:flex-col tw:gap-4 tw:py-5 tw:px-6 tw:border tw:border-transparent",
  "tw:[border-radius:6px_22px_22px_22px]",
  "tw:[background:linear-gradient(var(--surface),var(--surface))_padding-box,conic-gradient(from_var(--aa-orbit),transparent_0_62%,color-mix(in_srgb,var(--accent)_40%,transparent)_80%,var(--accent)_92%,transparent_100%)_border-box,linear-gradient(var(--line),var(--line))_border-box]",
  "tw:[animation:aa-orbit_2.6s_linear_infinite,aa-rise_.4s_ease_both] tw:motion-reduce:[animation:none]",
  "tw:[box-shadow:0_18px_40px_-28px_rgba(43,38,34,.35)]",
].join(" ");
const DOTS = "aa-ag-dots tw:inline-flex tw:gap-[3px] tw:items-end tw:h-3";
const DOT = [
  "tw:w-[5px] tw:h-[5px] tw:rounded-full tw:bg-accent tw:[animation:aa-ag-dot_1.2s_ease-in-out_infinite]",
  "tw:motion-reduce:[animation:none]",
].join(" ");
const DOCK = [
  "aa-ag-dock tw:sticky tw:bottom-0 tw:z-4 tw:mt-auto tw:pt-6 tw:pb-5",
  "tw:[background:linear-gradient(transparent,var(--page)_38%)]",
].join(" ");
const NOTE = "tw:m-0 tw:py-2.5 tw:px-3.5 tw:rounded-xl tw:border-l-3 tw:border-l-warn tw:bg-warn-soft tw:text-[.9rem]";

/** What the agent is doing now, in a few words: the call running, else the plan's step, else thinking. */
function doingNow(work: Work): string {
  const running = workCalls(work).filter((call) => call.state === "run");
  const last = running.at(-1);
  if (last) return `${last.words}…`;
  const now = planProgress(work.plan).now;
  if (now) return `${now}…`;
  return work.items.length ? "Putting the answer together…" : "Thinking about how to answer…";
}

function Dots() {
  return (
    <span class={DOTS} aria-hidden="true">
      <span class={DOT} />
      <span class={DOT} style={{ animationDelay: ".15s" }} />
      <span class={DOT} style={{ animationDelay: ".3s" }} />
    </span>
  );
}

/** The question being worked on, live. */
function Working({ work, startedAt, lit }: { work: Work; startedAt: number; lit: number }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), TICK_MS);
    return () => window.clearInterval(timer);
  }, []);
  const calls = workCalls(work);
  const took = Math.max(0, (now - startedAt) / MS_PER_SECOND);
  return (
    <article class="aa-ag-turn tw:flex tw:flex-col tw:gap-3.5" aria-live="polite">
      {work.question ? <p class={QUESTION}>{work.question}</p> : null}
      <section class={WORKING} aria-label="The agent is working">
        <header class="tw:flex tw:items-center tw:gap-3">
          <AgentMark size={34} busy />
          <span class="tw:flex tw:flex-col tw:gap-0.5 tw:min-w-0">
            <span class={`${SHINE} tw:font-medium tw:text-[1rem]`}>{doingNow(work)}</span>
            <span class="tw:flex tw:items-center tw:gap-2 tw:text-muted tw:text-[.8rem] tw:[font-variant-numeric:tabular-nums]">
              <Dots />
              {seconds(took)}
              {calls.length ? ` · ${calls.length} ${calls.length === 1 ? "call" : "calls"}` : ""}
            </span>
          </span>
        </header>
        <Plan plan={work.plan} live />
        {work.items.length ? <Steps items={work.items} lit={lit} /> : null}
      </section>
    </article>
  );
}

/** What the empty box says: what to ask (or to set a model up first), and that / lists the commands. */
function placeholderFor(isReady: boolean, large: boolean): string {
  if (!isReady) return "Set up a model first";
  if (large) return "Which Lambda failed last night, and why? Or type / for a command";
  return "Ask a follow-up, or / for a command…";
}

interface Asking {
  job: string;
  work: Work;
  startedAt: number;
}

/** The answer a turn event brings: a later turn of the same number (a question resumed) takes its place. */
function withTurn(turns: AgentTurn[], turn: AgentTurn): AgentTurn[] {
  const at = turns.findIndex((each) => each.number === turn.number && each.thread === turn.thread);
  if (at < 0) return [...turns, turn];
  const kept = [...turns];
  kept[at] = turn;
  return kept;
}

export function AgentPage() {
  const [setup, setSetup] = useState<AgentSetup | null>(null);
  const [problem, setProblem] = useState("");
  const [turns, setTurns] = useState<AgentTurn[]>([]);
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  const [asking, setAsking] = useState<Asking | null>(null);
  const [notes, setNotes] = useState<string[]>([]);
  const [lit, setLit] = useState(0);
  const [modelOpen, setModelOpen] = useState(false);
  const [seed, setSeed] = useState<{ text: string; times: number }>();
  const [scope, setScope] = useState<CommandScope>();
  const following = useRef<Following | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const litTimer = useRef(0);

  const light = useCallback((ref: number) => {
    setLit(ref);
    window.clearTimeout(litTimer.current);
    litTimer.current = window.setTimeout(() => setLit(0), LIGHT_MS);
  }, []);

  const follow = useCallback((job: string, work: Work) => {
    following.current?.close();
    setAsking({ job, work, startedAt: Date.now() });
    const done = () => {
      following.current?.close();
      following.current = null;
      setAsking(null);
    };
    following.current = followJobEvents(
      job,
      {
        step: (data) =>
          setAsking((now) => (now && now.job === job ? { ...now, work: applyStep(now.work, data as AgentStep) } : now)),
        turn: (data) => {
          const turn = (data as { turn: AgentTurn }).turn;
          setTurns((now) => withTurn(now, turn));
          setFresh((now) => new Set(now).add(`${turn.thread}:${turn.number}`));
        },
        note: (data) => setNotes((now) => [...now, (data as { text: string }).text]),
        done,
      },
      () => {
        setNotes((now) => [...now, "Lost the connection to the server while the agent worked."]);
        done();
      },
    );
  }, []);

  useEffect(() => {
    readSetup()
      .then((loaded) => {
        setSetup(loaded);
        setTurns(loaded.turns);
        setModelOpen(!loaded.model.ready);
        const busy = loaded.busy;
        if (busy) follow(busy.id, startWork(busy.arguments.question ?? ""));
      })
      .catch((error: Error) => setProblem(error.message));
    return () => following.current?.close();
  }, [follow]);

  useEffect(() => {
    if (asking || turns.length) end.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [turns.length, Boolean(asking), asking?.work.items.length]);

  const calls = useMemo(() => callsByRef(turns, asking ? workCalls(asking.work) : []), [turns, asking]);

  const ask = async (question: string, on: CommandScope | undefined = scope) => {
    setNotes([]);
    setModelOpen(false);
    try {
      const { job } = await askAgent(question, false, isCommandText(question) ? on : undefined);
      follow(job.id, startWork(question));
    } catch (error) {
      setNotes([(error as Error).message]);
    }
  };

  const choose = async (choice: "go" | "smaller" | "skip") => {
    const last = turns.at(-1);
    setNotes([]);
    try {
      const { job } = await resumeAgent(choice);
      const work = startWork(last?.question ?? "");
      const items = (last?.calls ?? []).map((call) => ({ kind: "call" as const, call }));
      follow(job.id, { ...work, items, plan: last?.plan ?? [] });
    } catch (error) {
      setNotes([(error as Error).message]);
    }
  };

  const stop = () => {
    if (asking) stopQuestion(asking.job).catch(() => undefined);
  };

  const startOver = async () => {
    try {
      const conversation = await newConversation();
      setTurns(conversation.turns);
      setNotes([]);
    } catch (error) {
      setNotes([(error as Error).message]);
    }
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
  if (!setup) return <p class={LOADING}>Waking the agent…</p>;

  const isReady = setup.model.ready;
  const shownTurns = asking ? turns.filter((turn) => !turn.waiting.length) : turns;
  const panel = modelOpen ? (
    <ModelPanel
      model={setup.model}
      onClose={() => setModelOpen(false)}
      onChanged={(changed) => {
        setSetup(changed);
        setTurns(changed.turns);
        setModelOpen(!changed.model.ready);
      }}
    />
  ) : (
    <ModelPill model={setup.model} onOpen={() => setModelOpen(true)} />
  );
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
      onStop={stop}
    />
  );

  if (!turns.length && !asking) {
    return (
      <div class={PAGE}>
        <Hero setup={setup} composer={composer(true)} model={panel} onPick={pick} onCommand={runCommand} />
        {notes.map((note) => (
          <p key={note} class={`${NOTE} ${COLUMN}`}>
            {note}
          </p>
        ))}
      </div>
    );
  }

  return (
    <div class={PAGE}>
      <div class={`${COLUMN} ${TOP}`}>
        <AgentMark size={30} busy={Boolean(asking)} />
        <span class="tw:font-semibold tw:text-[1.05rem]">Agent</span>
        <span class="tw:ml-auto tw:flex tw:items-center tw:gap-2">
          {modelOpen ? null : panel}
          <button type="button" class={GHOST} onClick={startOver} disabled={Boolean(asking)}>
            <Plus size={14} aria-hidden="true" /> New conversation
          </button>
        </span>
      </div>
      {modelOpen ? <div class={`${COLUMN} tw:mb-5`}>{panel}</div> : null}
      <div class={`${COLUMN} tw:flex tw:flex-col tw:gap-9`}>
        {shownTurns.map((turn) => (
          <Answered
            key={`${turn.thread}:${turn.number}`}
            turn={turn}
            calls={calls}
            lit={lit}
            light={light}
            onChoose={choose}
            busy={Boolean(asking)}
            fresh={fresh.has(`${turn.thread}:${turn.number}`)}
          />
        ))}
        {asking ? <Working work={asking.work} startedAt={asking.startedAt} lit={lit} /> : null}
        {notes.map((note) => (
          <p key={note} class={NOTE}>
            {note}
          </p>
        ))}
        <div ref={end} />
      </div>
      <div class={DOCK}>
        <div class={COLUMN}>{composer(false)}</div>
      </div>
    </div>
  );
}
