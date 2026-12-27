/**
 * The Agent page: a new session (#/agent) or one of them (#/agent/<id>), with the others listed beside it once there are
 * any (SessionList.tsx), so several questions are worked on at once and all of them are in view. A new session is a plain
 * start: what it reads, the question box, questions it answers well and the checks every service shares. Then the
 * conversation in one column: each question in a bubble on the right, and beside the agent's mark its work as it
 * happened (what it says, its steps and helper agents in plain words, and what each found: Work.tsx),
 * folded once it has answered, then the answer, whose [n] citations open the call they cite in that work. The question
 * box, which names the session's model and picks another for new ones (ModelMenu.tsx), stays under the conversation;
 * while the agent works it's Stop, and over it a line opens to everything running now (RunningNow.tsx). A question is a job on the server (server/agent_sessions.py): its steps come as
 * 'step' events, the answer as a 'turn'. A session opened while its question runs follows it from its start. An address with a command (#/agent?command=slow&service=...&target=..., what a
 * service's side opens) starts a session with it on that thing, or puts it in the box when it needs a thing it wasn't
 * given, then goes back to #/agent so a reload doesn't run it again; the scope stays for the commands typed after.
 */

import { ShieldCheck } from "lucide-preact";
import { useCallback, useEffect, useMemo, useRef, useState } from "preact/hooks";
import { sessions } from "../../agentSessions";
import type { AgentCommandInfo, CommandScope, Suggestion } from "../../api/agent";
import { AGENT_PAGE, callsByRef, canRetry, turnKey, workCalls } from "../../lib/agent";
import { commandAsked, completed } from "../../lib/agentCommands";
import { queueWords, sessionAddress, sessionIdOf } from "../../lib/agentSessions";
import { artifactRequest } from "../../lib/artifacts";
import { currentRoute, hash } from "../../state";
import { LOADING } from "../look";
import { Answered } from "./Answer";
import { ArtifactPanel, useArtifact } from "./ArtifactPanel";
import { AskNext, useFollowUps } from "./AskNext";
import { Composer } from "./Composer";
import { ModelMenu } from "./ModelMenu";
import { NoAnswer } from "./NoAnswer";
import { AgentMark, NARROW_ANSWERS, NOTE } from "./parts";
import { RunningNow } from "./RunningNow";
import { SessionList } from "./SessionList";
import { SessionTitle } from "./SessionTitle";
import { Start } from "./Start";
import { useConversation } from "./useConversation";
import { Working } from "./Working";

const PAGE = "aa-agent tw:relative tw:flex tw:flex-col tw:min-h-[calc(100vh_-_160px)]";
const BESIDE = [
  "aa-as-layout tw:grid tw:grid-cols-[264px_minmax(0,1fr)] tw:gap-x-9",
  "tw:[@media(max-width:1000px)]:grid-cols-[210px_minmax(0,1fr)] tw:[@media(max-width:1000px)]:gap-x-5",
  "tw:[&:is(html_*):has(.aa-artifact)]:grid-cols-[minmax(0,1fr)] tw:[&:has(.aa-artifact)>:first-child]:hidden",
].join(" ");
/** The conversation in a column of its own with an artifact beside it; the other sessions' list makes room for it. */
const WITH_ARTIFACT = [
  "aa-ag-with-artifact tw:grid tw:grid-cols-[minmax(340px,min(34vw,440px))_minmax(0,1fr)] tw:gap-x-7",
  NARROW_ANSWERS,
].join(" ");
const COLUMN = "aa-ag-column tw:flex tw:flex-col tw:flex-1 tw:min-w-0 tw:w-full tw:max-w-[880px] tw:mx-auto";
const TOP = [
  "aa-ag-top tw:sticky tw:top-0 tw:z-4 tw:flex tw:items-center tw:gap-2.5 tw:py-3 tw:mb-8 tw:border-b tw:border-line",
  "tw:bg-page tw:whitespace-nowrap",
].join(" ");
const READ_ONLY = [
  "aa-ag-readonly tw:inline-flex tw:items-center tw:gap-1 tw:py-px tw:px-2 tw:rounded-full tw:text-ok",
  "tw:text-[.74rem] tw:font-medium tw:bg-[color-mix(in_srgb,var(--ok)_10%,var(--surface))]",
].join(" ");
const DOCK = [
  "aa-ag-dock tw:sticky tw:bottom-0 tw:z-4 tw:mt-auto tw:pt-6 tw:pb-5",
  "tw:[background:linear-gradient(transparent,var(--page)_38%)]",
].join(" ");

/** That the agent only reads. */
function ReadOnly() {
  return (
    <span class={READ_ONLY} title="Every AWS call goes through a guard that refuses anything but reads">
      <ShieldCheck size={12} aria-hidden="true" /> read-only
    </span>
  );
}

/** What the empty box says: what to ask (or to pick a model first), and that / lists the commands. */
function placeholderFor(isReady: boolean, large: boolean, isNarrow: boolean): string {
  if (!isReady) return "Pick a model first";
  if (isNarrow) return "Ask a follow-up…";
  if (large) return "Which Lambda failed last night, and why?";
  return "Ask a follow-up, or / for a command…";
}

/** A session that can't be opened, with the way to a new one. */
function NotOpened({ problem }: { problem: string }) {
  return (
    <p class={NOTE}>
      {problem} <a href={sessionAddress("")}>Start a new session</a>
    </p>
  );
}

/** The open page with the other sessions beside it, once there are any. */
export function AgentPage() {
  const open = sessionIdOf(currentRoute());
  const isListed = Boolean(sessions.value?.length);
  const leave = (id: string) => {
    if (id === open) location.hash = sessionAddress("");
  };
  return (
    <div class={isListed ? BESIDE : undefined}>
      {isListed ? <SessionList open={open} onDeleted={leave} /> : null}
      <OpenSession key="open" session={open} />
    </div>
  );
}

function OpenSession({ session }: { session: string }) {
  const conversation = useConversation(session, "", (line) => {
    location.hash = sessionAddress(line.id);
  });
  const { setup, problem, turns, fresh, asking, watched, notes, unanswered } = conversation;
  const [picked, setPicked] = useState(0);
  const [seed, setSeed] = useState<{ text: string; times: number }>();
  const [scope, setScope] = useState<CommandScope>();
  const end = useRef<HTMLDivElement>(null);

  const cite = useCallback((ref: number) => setPicked((now) => (now === ref ? 0 : ref)), []);

  useEffect(() => {
    if (asking) setPicked(0);
  }, [asking?.job]);

  useEffect(() => {
    setPicked(0);
  }, [session]);

  useEffect(() => {
    if (asking || turns.length) end.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [session, turns.length, Boolean(asking)]);

  const calls = useMemo(() => callsByRef(turns, asking ? workCalls(asking.work) : []), [turns, asking]);
  const next = useFollowUps(turns, Boolean(asking));
  const artifact = useArtifact(conversation, session);
  const hasPanel = Boolean(artifact.page || artifact.making);

  const ask = (question: string, on: CommandScope | undefined = scope) => conversation.ask(question, on);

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

  if (problem) return <NotOpened problem={problem} />;
  if (!setup || conversation.isOpening) return <p class={LOADING}>Opening the agent…</p>;

  const isReady = setup.model.ready;
  const model = conversation.model ?? setup.model;
  const line = sessions.value?.find((each) => each.id === session);
  const shownTurns = asking ? turns.filter((turn) => !turn.waiting.length) : turns;
  const modelMenu = (
    <ModelMenu
      model={model}
      inSession={Boolean(session)}
      onChanged={(changed) => {
        conversation.changed(changed);
        if (session) location.hash = sessionAddress("");
      }}
    />
  );
  const composer = (large: boolean) => (
    <Composer
      key={session}
      large={large}
      busy={Boolean(asking)}
      disabled={!isReady}
      seed={seed}
      commands={setup.commands}
      scope={scope}
      onClearScope={() => setScope((now) => (now ? { ...now, target: "" } : now))}
      placeholder={placeholderFor(isReady, large, hasPanel)}
      onSend={ask}
      onStop={conversation.stop}
      followUps={large ? [] : next.questions}
      active={next.active}
      onActive={next.setActive}
      model={modelMenu}
    />
  );
  const noteLines = notes.map((note) => (
    <p key={note} class={NOTE}>
      {note}
    </p>
  ));

  if (!turns.length && !asking && !unanswered) {
    return (
      <div class={PAGE}>
        <Start setup={setup} composer={composer(true)} onPick={pick} onCommand={runCommand} />
        <div class="tw:w-full tw:max-w-[760px] tw:mx-auto">{noteLines}</div>
      </div>
    );
  }

  return (
    <div class={hasPanel ? WITH_ARTIFACT : undefined}>
      <div class={PAGE}>
        <div class={COLUMN}>
          <div class={TOP}>
            <AgentMark size={26} />
            <SessionTitle id={session} title={line?.title ?? "Agent"} />
            <ReadOnly />
          </div>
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
                onMake={!asking ? (kind) => ask(artifactRequest(kind, turn, turns)) : undefined}
                openPage={artifact.making ? "" : (artifact.page?.id ?? "")}
                onOpenPage={artifact.open}
              />
            ))}
            {asking ? (
              <Working
                work={asking.work}
                startedAt={asking.startedAt}
                waiting={asking.isQueued ? queueWords(line?.ahead ?? 0) : ""}
                picked={picked}
                onPick={cite}
              />
            ) : null}
            {unanswered ? <NoAnswer unanswered={unanswered} onRetry={() => ask(unanswered.question)} /> : null}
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
          <div class={DOCK}>
            <RunningNow session={session} items={asking?.work.items ?? []} />
            {composer(false)}
          </div>
        </div>
      </div>
      <ArtifactPanel shown={artifact} onChange={asking ? undefined : conversation.change} />
    </div>
  );
}
