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
  refAnchor,
  seconds,
  startWork,
  type Work,
  type WorkItem,
  workCalls,
} from "../../lib/agent";
import { commandAsked, completed, isCommandText } from "../../lib/agentCommands";
import { currentRoute, hash } from "../../state";
import { GHOST, LOADING, SPIN } from "../look";
import { Answered, Asked } from "./Answer";
import { Composer } from "./Composer";
import { ModelPanel, ModelPill } from "./ModelPanel";
import { AgentMark } from "./parts";
import { Start } from "./Start";
import { Plan, Sources } from "./Work";

const TICK_MS = 1000;
const MS_PER_SECOND = 1000;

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
const NOTE = "tw:m-0 tw:py-2.5 tw:px-3.5 tw:rounded-lg tw:bg-warn-soft tw:text-[.9rem]";

/** What the agent is doing now, in a few words: the call running, else the plan's step, else thinking. */
function doingNow(work: Work): string {
  const running = workCalls(work).filter((call) => call.state === "run");
  const last = running.at(-1);
  if (last) return `${last.words}…`;
  const now = planProgress(work.plan).now;
  if (now) return `${now}…`;
  return work.items.length ? "Putting the answer together…" : "Working out how to answer…";
}

/** The question being worked on, live: what it's doing now, for how long and how many calls so far. */
function Working({ work, startedAt }: { work: Work; startedAt: number }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), TICK_MS);
    return () => window.clearInterval(timer);
  }, []);
  const calls = workCalls(work);
  const took = Math.max(0, (now - startedAt) / MS_PER_SECOND);
  return (
    <article class="aa-ag-turn tw:flex tw:flex-col tw:gap-4" aria-live="polite">
      {work.question ? <Asked question={work.question} command="" /> : null}
      <p class="aa-ag-working tw:m-0 tw:flex tw:items-center tw:gap-2.5 tw:text-[.95rem]">
        <span class={SPIN} aria-hidden="true" />
        <span>{doingNow(work)}</span>
        <span class="tw:text-muted tw:text-[.82rem] tw:[font-variant-numeric:tabular-nums]">
          {seconds(took)}
          {calls.length ? ` · ${calls.length} ${calls.length === 1 ? "source" : "sources"} so far` : ""}
        </span>
      </p>
    </article>
  );
}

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

function turnKey(turn: AgentTurn): string {
  return `${turn.thread}:${turn.number}`;
}

/** The answer whose sources the column shows: the one holding the source picked, else the one asked for, else the last. */
function sourcesTurn(turns: AgentTurn[], picked: number, shown: string): AgentTurn | undefined {
  const holding = picked ? turns.find((turn) => turn.calls.some((call) => call.ref === picked)) : undefined;
  return holding ?? turns.find((turn) => turnKey(turn) === shown) ?? turns.at(-1);
}

/** '4 calls · 0.3s': what the column's header says of an answer's sources. */
function sourcesAbout(turn: AgentTurn): string {
  const count = turn.calls.length;
  return `${count} ${count === 1 ? "call" : "calls"} · ${seconds(turn.numbers.seconds)}`;
}

export function AgentPage() {
  const [setup, setSetup] = useState<AgentSetup | null>(null);
  const [problem, setProblem] = useState("");
  const [turns, setTurns] = useState<AgentTurn[]>([]);
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  const [asking, setAsking] = useState<Asking | null>(null);
  const [notes, setNotes] = useState<string[]>([]);
  const [picked, setPicked] = useState(0);
  const [shown, setShown] = useState("");
  const [modelOpen, setModelOpen] = useState(false);
  const [seed, setSeed] = useState<{ text: string; times: number }>();
  const [scope, setScope] = useState<CommandScope>();
  const following = useRef<Following | null>(null);
  const end = useRef<HTMLDivElement>(null);

  const cite = useCallback((ref: number) => setPicked((now) => (now === ref ? 0 : ref)), []);

  const follow = useCallback((job: string, work: Work) => {
    following.current?.close();
    setAsking({ job, work, startedAt: Date.now() });
    setPicked(0);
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
          setFresh((now) => new Set(now).add(turnKey(turn)));
          setShown(turnKey(turn));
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
  }, [turns.length, Boolean(asking)]);

  useEffect(() => {
    if (picked) document.getElementById(refAnchor(picked))?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [picked]);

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
      setPicked(0);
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
  if (!setup) return <p class={LOADING}>Opening the agent…</p>;

  const isReady = setup.model.ready;
  const shownTurns = asking ? turns.filter((turn) => !turn.waiting.length) : turns;
  const panel = (
    <ModelPanel
      model={setup.model}
      onClose={() => setModelOpen(false)}
      onChanged={(changed) => {
        setSetup(changed);
        setTurns(changed.turns);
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
      onStop={stop}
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
                onChoose={choose}
                busy={Boolean(asking)}
                fresh={fresh.has(turnKey(turn))}
              />
            ))}
            {asking ? <Working work={asking.work} startedAt={asking.startedAt} /> : null}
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
