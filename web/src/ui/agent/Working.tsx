/**
 * The question the agent is working on, live, as the Agent page and the Ask drawer show it: the question, what
 * the agent is doing now (the call running, else its plan's step, else thinking), for how long and how many sources so
 * far.
 */

import { useEffect, useState } from "preact/hooks";
import { planProgress, seconds, type Work, workCalls } from "../../lib/agent";
import { SPIN } from "../look";
import { Asked } from "./Answer";

const TICK_MS = 1000;
const MS_PER_SECOND = 1000;

/** What the agent is doing now, in a few words: the call running, else the plan's step, else thinking. */
function doingNow(work: Work): string {
  const running = workCalls(work).filter((call) => call.state === "run");
  const last = running.at(-1);
  if (last) return `${last.words}…`;
  const now = planProgress(work.plan).now;
  if (now) return `${now}…`;
  return work.items.length ? "Putting the answer together…" : "Working out how to answer…";
}

export function Working({ work, startedAt, focus = [] }: { work: Work; startedAt: number; focus?: string[] }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), TICK_MS);
    return () => window.clearInterval(timer);
  }, []);
  const calls = workCalls(work);
  const took = Math.max(0, (now - startedAt) / MS_PER_SECOND);
  return (
    <article class="aa-ag-turn tw:flex tw:flex-col tw:gap-4" aria-live="polite">
      {work.question ? <Asked question={work.question} command="" focus={focus} /> : null}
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
