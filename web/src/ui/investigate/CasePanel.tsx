/**
 * An investigation on the page it was asked from: what the agent has found so far (CaseView), its checks arriving
 * under it while it works and folded to one line once it's done (a number in the case opens the check it names), then
 * what's asked of it next, answered here too. It's one of the agent's sessions, so it goes on when the page is left and
 * the Agent page has all of it.
 */

import { ArrowUpRight, ChevronUp, Square } from "lucide-preact";
import { useCallback, useEffect, useMemo, useRef, useState } from "preact/hooks";
import { sessions } from "../../agentSessions";
import type { AgentCall, AgentCase, AgentTurn, SessionLine } from "../../api/agent";
import { MarkContext } from "../../blocks/Markdown";
import { callsByRef, trailOf, troubleOf, turnKey, type WorkItem, workCalls } from "../../lib/agent";
import { queueWords, sessionAddress } from "../../lib/agentSessions";
import { isCaseCall } from "../../lib/investigate";
import { openAgent } from "../../state";
import { Answered, Cites, Waiting } from "../agent/Answer";
import { type Asking, type Conversation, useConversation } from "../agent/useConversation";
import { Trail } from "../agent/Work";
import { Working } from "../agent/Working";
import { Icon } from "../Icon";
import { GHOST, LOADING, OV_PANEL, RUN, SHINE, SPIN } from "../look";
import { Trouble } from "../nim/Said";
import { CaseView } from "./CaseView";
import type { PanelProps } from "./Investigations";

const PANEL = `aa-iv ${OV_PANEL} tw:flex tw:flex-col tw:gap-4.5 tw:[scroll-margin-top:150px]`;
const FOOT = "aa-iv-foot tw:flex tw:items-center tw:gap-2.5 tw:pt-3.5 tw:border-t tw:border-line";
const BOX = [
  "aa-iv-ask tw:flex-1 tw:min-w-0 tw:py-2 tw:px-3 tw:border tw:border-line-2 tw:rounded-lg tw:bg-paper tw:text-ink",
  "tw:[&:is(html_*)]:[font:.88rem_var(--sans)]",
].join(" ");
const LINK = [
  "tw:inline-flex tw:items-center tw:gap-1 tw:p-0 tw:border-0 tw:[background:none] tw:text-accent-deep tw:cursor-pointer",
  "tw:[&:is(html_*)]:[font:500_.84rem_var(--sans)] tw:hover:underline tw:underline-offset-[3px] tw:whitespace-nowrap",
].join(" ");
const nothing = () => undefined;

/** The work without the calls that only draw the case. */
function checksOf(items: WorkItem[]): WorkItem[] {
  return items.filter((item) => item.kind !== "call" || !isCaseCall(item.call));
}

/** What stands in for the case while the agent hasn't said anything yet. */
function Starting({ asking, ahead, onStop }: { asking: Asking; ahead: number; onStop: () => void }) {
  return (
    <p class="aa-iv-starting tw:m-0 tw:flex tw:items-center tw:gap-2.5">
      <span class={SPIN} aria-hidden="true" />
      <span class={SHINE}>{asking.isQueued ? queueWords(ahead) : "Reading what's behind this…"}</span>
      <button type="button" class={`${GHOST} tw:ml-auto`} onClick={onStop}>
        <Icon of={Square} size={12} /> Stop
      </button>
    </p>
  );
}

/** The investigation itself: the case with its checks, live or as it ended. */
function Investigation({
  turn,
  found,
  live,
  talk,
  picked,
  onCite,
  onFold,
  ahead,
}: {
  turn: AgentTurn | undefined;
  found: AgentCase | null;
  /** The question at work when it's the investigation itself, else null. */
  live: Asking | null;
  talk: Conversation;
  picked: number;
  onCite: (ref: number) => void;
  onFold: () => void;
  ahead: number;
}) {
  const waiting: AgentCall | undefined = live ? undefined : turn?.waiting[0];
  const trouble = turn && !waiting ? troubleOf(turn) : "";
  const items = live ? live.work.items : trailOf(turn?.calls ?? [], turn ? talk.watched.get(turnKey(turn)) : []);
  const plan = live ? live.work.plan : (turn?.plan ?? []);
  const actions = live ? (
    <button type="button" class={GHOST} onClick={talk.stop}>
      <Icon of={Square} size={12} /> Stop
    </button>
  ) : (
    <button type="button" class={GHOST} onClick={onFold}>
      <Icon of={ChevronUp} /> Fold
    </button>
  );
  return (
    <>
      {trouble ? <Trouble>{trouble}</Trouble> : null}
      {found ? <CaseView found={found} isLive={live !== null} actions={actions} /> : null}
      {!found && live ? <Starting asking={live} ahead={ahead} onStop={talk.stop} /> : null}
      {waiting ? <Waiting call={waiting} onChoose={talk.choose} /> : null}
      <Trail
        key={live ? "live" : "done"}
        items={checksOf(items)}
        plan={plan}
        took={turn?.numbers.seconds ?? 0}
        live={live !== null}
        picked={picked}
        onPick={onCite}
      />
    </>
  );
}

/** What was asked after the investigation, and the answers. */
function Further({ talk, turns, calls, picked, onCite }: FurtherProps) {
  if (!turns.length) return null;
  return (
    <div class="aa-iv-further tw:flex tw:flex-col tw:gap-6 tw:pt-4.5 tw:border-t tw:border-line">
      {turns.map((turn) => (
        <Answered
          key={turnKey(turn)}
          turn={turn}
          calls={calls}
          watched={talk.watched.get(turnKey(turn))}
          picked={picked}
          onCite={onCite}
          onChoose={talk.choose}
          busy={talk.asking !== null}
          fresh={talk.fresh.has(turnKey(turn))}
        />
      ))}
    </div>
  );
}

interface FurtherProps {
  talk: Conversation;
  turns: AgentTurn[];
  calls: Map<number, AgentCall>;
  picked: number;
  onCite: (ref: number) => void;
}

function Foot({ session, isBusy, onAsk }: { session: string; isBusy: boolean; onAsk: (question: string) => void }) {
  const [text, setText] = useState("");
  const send = (event: Event) => {
    event.preventDefault();
    if (!text.trim() || isBusy) return;
    onAsk(text.trim());
    setText("");
  };
  return (
    <form class={FOOT} onSubmit={send}>
      <input
        class={BOX}
        value={text}
        placeholder="Ask about what it found, or tell it what to check next"
        aria-label="Ask about what it found"
        onInput={(event) => setText(event.currentTarget.value)}
      />
      <button type="submit" class={RUN} disabled={isBusy || !text.trim()}>
        Ask
      </button>
      <button type="button" class={LINK} onClick={() => openAgent(sessionAddress(session))}>
        Open the conversation
        <Icon of={ArrowUpRight} size={13} />
      </button>
    </form>
  );
}

function Earlier({ sessions: earlier, onPick }: { sessions: SessionLine[]; onPick: (session: string) => void }) {
  if (!earlier.length) return null;
  return (
    <p class="aa-iv-earlier tw:m-0 tw:flex tw:flex-wrap tw:items-baseline tw:gap-x-4 tw:gap-y-1 tw:text-[.84rem] tw:text-muted">
      <span>Earlier</span>
      {earlier.map((line) => (
        <button key={line.id} type="button" class={LINK} onClick={() => onPick(line.id)}>
          {line.title}
        </button>
      ))}
    </p>
  );
}

/** The turn that investigated (the first), and the newest case any turn since has shown. */
function newestCase(talk: Conversation): AgentCase | null {
  const shown = talk.turns.findLast((turn) => turn.case)?.case ?? null;
  return talk.asking?.work.found ?? shown;
}

export function CasePanel({ session, earlier, onPick, onFold, onCase }: PanelProps) {
  const talk = useConversation(session, "", nothing);
  const { turns, asking, problem, unanswered, isOpening } = talk;
  const box = useRef<HTMLElement>(null);
  const [picked, setPicked] = useState(0);
  useEffect(() => box.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }), [session]);
  const onCite = useCallback((ref: number) => setPicked((now) => (now === ref ? 0 : ref)), []);
  const found = newestCase(talk);
  const [first, ...rest] = turns;
  const isFirstLive = asking !== null && (first === undefined || first.waiting.length > 0);
  const live = isFirstLive ? asking : null;
  const calls = useMemo(() => callsByRef(turns, asking ? workCalls(asking.work) : []), [turns, asking]);
  const cite = useMemo(
    () => (text: string) => <Cites text={text} calls={calls} picked={picked} onCite={onCite} />,
    [calls, picked, onCite],
  );
  const ahead = sessions.value?.find((line) => line.id === session)?.ahead ?? 0;
  useEffect(() => onCase(live ? null : found), [found, live === null]);

  const isPlainAnswer = first !== undefined && found === null && live === null;
  return (
    <section ref={box} class={PANEL} aria-label="Investigation" aria-busy={asking !== null}>
      {problem ? <Trouble>{problem}</Trouble> : null}
      {isOpening && !first && !live ? <p class={LOADING}>Opening the investigation…</p> : null}
      <MarkContext.Provider value={cite}>
        {!isPlainAnswer && (first || live) ? (
          <Investigation
            turn={first}
            found={found}
            live={live}
            talk={talk}
            picked={picked}
            onCite={onCite}
            onFold={onFold}
            ahead={ahead}
          />
        ) : null}
      </MarkContext.Provider>
      <Further talk={talk} turns={isPlainAnswer ? turns : rest} calls={calls} picked={picked} onCite={onCite} />
      {asking && !live ? (
        <Working
          work={asking.work}
          startedAt={asking.startedAt}
          waiting={asking.isQueued ? queueWords(ahead) : ""}
          picked={picked}
          onPick={onCite}
        />
      ) : null}
      {unanswered ? <Trouble>{unanswered.problem}</Trouble> : null}
      {talk.notes.map((note) => (
        <p key={note} class="tw:m-0 tw:text-muted tw:text-[.88rem]">
          {note}
        </p>
      ))}
      {first || unanswered ? <Foot session={session} isBusy={asking !== null} onAsk={talk.ask} /> : null}
      <Earlier sessions={earlier} onPick={onPick} />
    </section>
  );
}
