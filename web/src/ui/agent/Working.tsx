/**
 * The question the agent is working on, live, as the Agent page and the Ask drawer show it: the question in its
 * bubble, then beside the agent's mark its work as it happens (its plan, its thoughts and each step and helper, filling in as
 * each starts and ends), and a line saying what it's doing now (the call running, else its plan's step, else
 * thinking, or that it waits for its turn), for how long and how many steps so far.
 */

import { useEffect, useState } from "preact/hooks";
import { planProgress, seconds, sentence, stepsLine, type Work, workCalls } from "../../lib/agent";
import { SHINE, SPIN } from "../look";
import { Asked, REPLY } from "./Answer";
import { AgentMark } from "./parts";
import { Trail } from "./Work";

const TICK_MS = 1000;
const MS_PER_SECOND = 1000;

/** What the agent is doing now, in a few words: the call running, else the plan's step, else thinking. */
function doingNow(work: Work): string {
  const running = workCalls(work).filter((call) => call.state === "run");
  const helpers = running.filter((call) => call.helper).length;
  if (helpers) return helpers === 1 ? "A helper is on it…" : `${helpers} helpers are on it…`;
  const last = running.at(-1);
  if (last) return `${sentence(last.words)}…`;
  const now = planProgress(work.plan).now;
  if (now) return `${now}…`;
  return work.items.length ? "Putting the answer together…" : "Working out how to answer…";
}

interface WorkingProps {
  work: Work;
  startedAt: number;
  /** Why it hasn't started, when it waits for its turn. */
  waiting?: string;
  /** The call open in the trail, 0 for none. */
  picked?: number;
  onPick?: (ref: number) => void;
}

/** The work without its question: each step as it happens, and what it's doing now. */
export function WorkingBody({ work, startedAt, waiting = "", picked = 0, onPick = () => undefined }: WorkingProps) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), TICK_MS);
    return () => window.clearInterval(timer);
  }, []);
  const calls = workCalls(work);
  const took = Math.max(0, (now - startedAt) / MS_PER_SECOND);
  return (
    <div class="tw:flex tw:flex-col tw:gap-3 tw:min-w-0 tw:pt-[3px]">
      <Trail items={work.items} plan={work.plan} took={took} live picked={picked} onPick={onPick} />
      <p class="aa-ag-working tw:m-0 tw:flex tw:items-center tw:gap-2.5 tw:text-[.92rem] tw:pl-1.5">
        <span class={SPIN} aria-hidden="true" />
        <span class={SHINE}>{waiting || doingNow(work)}</span>
        <span class="tw:text-muted tw:text-[.8rem] tw:[font-variant-numeric:tabular-nums]">
          {seconds(took)}
          {calls.length ? ` · ${stepsLine(calls)[0]} so far` : ""}
        </span>
      </p>
    </div>
  );
}

export function Working({ focus = [], ...shown }: WorkingProps & { focus?: string[] }) {
  const { work } = shown;
  const isRunning = workCalls(work).some((call) => call.state === "run");
  return (
    <article class="aa-ag-turn tw:flex tw:flex-col tw:gap-5" aria-live="polite">
      {work.question ? <Asked question={work.question} command="" focus={focus} /> : null}
      <div class={REPLY}>
        <AgentMark size={34} mood={isRunning ? "working" : "thinking"} />
        <WorkingBody {...shown} />
      </div>
    </article>
  );
}
