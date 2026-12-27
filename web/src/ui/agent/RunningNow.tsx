/**
 * Everything the agent has running now, over the question box: one line ("Running now: 2 helpers, 1 step, 1 other
 * session") that opens to a row for each: this question's helpers with what each is doing, its steps, then the other
 * sessions at work, each a link to it with a Stop of its own. Nothing shows while nothing runs.
 */

import { Bot, ChevronRight, MessagesSquare, Square } from "lucide-preact";
import type { ComponentChildren } from "preact";
import { useState } from "preact/hooks";
import { refreshSessions, sessions } from "../../agentSessions";
import { type SessionLine, stopSession } from "../../api/agent";
import { type RunningTask, runningTasks, seconds, type WorkItem } from "../../lib/agent";
import { isUnderWay, runningWords, sessionAddress, underTitle } from "../../lib/agentSessions";
import { Icon } from "../Icon";
import { SPIN } from "../look";
import { ServiceBadges } from "./parts";

const BOX = [
  "aa-ag-running tw:mb-2 tw:rounded-xl tw:border tw:border-line tw:bg-surface tw:overflow-hidden",
  "tw:text-[.84rem]",
].join(" ");
const HEAD = [
  "aa-ag-running-head tw:flex tw:items-center tw:gap-2.5 tw:w-full tw:py-2 tw:px-3 tw:border-0 tw:[background:none]",
  "tw:text-left tw:cursor-pointer tw:[&:is(html_*)]:[font:.84rem/1.4_var(--sans)] tw:[&:is(html_*)]:text-ink",
  "tw:hover:bg-paper-2",
].join(" ");
const ROWS = "tw:m-0 tw:p-0 tw:list-none tw:max-h-[232px] tw:overflow-y-auto tw:border-t tw:border-line";
const ROW = [
  "aa-ag-running-row tw:grid tw:grid-cols-[18px_minmax(0,1fr)_auto] tw:items-center tw:gap-x-2.5 tw:py-1.5 tw:px-3",
  "tw:border-t tw:border-line tw:first:border-t-0",
].join(" ");
const STOP = [
  "tw:inline-flex tw:p-1 tw:border-0 tw:rounded-md tw:[background:none] tw:text-muted tw:cursor-pointer",
  "tw:hover:text-bad tw:hover:bg-bad-soft",
].join(" ");
const ICON = 15;

/** One thing running: its icon, its name over what it's doing, and what's on its right. */
function Row({
  icon,
  title,
  doing,
  children,
}: {
  icon: ComponentChildren;
  title: ComponentChildren;
  doing: string;
  children?: ComponentChildren;
}) {
  return (
    <li class={ROW}>
      {icon}
      <span class="tw:min-w-0">
        <span class="tw:block tw:truncate">{title}</span>
        {doing ? <span class="tw:block tw:truncate tw:text-[.78rem] tw:text-muted">{doing}</span> : null}
      </span>
      <span class="tw:inline-flex tw:items-center tw:gap-2">{children}</span>
    </li>
  );
}

function TaskRow({ task }: { task: RunningTask }) {
  const icon = task.isHelper ? (
    <Bot size={ICON} class="tw:text-accent-deep" aria-label="Helper" />
  ) : (
    <span class={SPIN} role="img" aria-label="Step" />
  );
  return (
    <Row icon={icon} title={task.title} doing={task.doing}>
      <ServiceBadges codes={task.services} size={ICON} />
    </Row>
  );
}

function SessionRow({ session }: { session: SessionLine }) {
  const title = (
    <a class="tw:text-ink tw:hover:text-accent-deep" href={sessionAddress(session.id)}>
      {session.title}
    </a>
  );
  const stop = () => stopSession(session.id).finally(refreshSessions);
  return (
    <Row
      icon={<MessagesSquare size={ICON} class="tw:text-muted" aria-label="Session" />}
      title={title}
      doing={underTitle(session)}
    >
      <span class="tw:text-[.76rem] tw:text-muted tw:[font-variant-numeric:tabular-nums]">
        {session.state === "working" ? seconds(session.seconds) : ""}
      </span>
      <button type="button" class={STOP} aria-label={`Stop ${session.title}`} title="Stop this session" onClick={stop}>
        <Icon of={Square} alone size={12} />
      </button>
    </Row>
  );
}

/** What runs in the session open (`session`, '' for a new one; `items` its question's work) and in the others. */
export function RunningNow({ session, items }: { session: string; items: WorkItem[] }) {
  const [isOpen, setOpen] = useState(false);
  const tasks = runningTasks(items);
  const others = (sessions.value ?? []).filter((each) => each.id !== session && isUnderWay(each));
  if (!tasks.length && !others.length) return null;
  return (
    <section class={BOX} aria-label="Running now">
      <button type="button" class={HEAD} aria-expanded={isOpen} onClick={() => setOpen((now) => !now)}>
        <span class={SPIN} aria-hidden="true" />
        <span>
          <span class="tw:font-medium">Running now</span>
          <span class="tw:text-muted"> · {runningWords(tasks, others.length)}</span>
        </span>
        <ChevronRight
          size={14}
          class={`tw:ml-auto tw:text-muted tw:[transition:rotate_.18s_ease]${isOpen ? " tw:-rotate-90" : ""}`}
          aria-hidden="true"
        />
      </button>
      {isOpen ? (
        <ul class={ROWS}>
          {tasks.map((task) => (
            <TaskRow key={task.key} task={task} />
          ))}
          {others.map((other) => (
            <SessionRow key={other.id} session={other} />
          ))}
        </ul>
      ) : null}
    </section>
  );
}
