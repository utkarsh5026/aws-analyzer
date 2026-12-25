/**
 * One task as a line that opens: what it's doing or why it stopped, then what that means, what to do, ECS's own words,
 * and the last lines it wrote (GET /api/ecs/task-log), read from CloudWatch Logs when the line is opened. A service's
 * Tasks tab and the list's "Tasks run on their own" both draw their tasks with it.
 */

import { ChevronDown } from "lucide-preact";
import { useState } from "preact/hooks";
import type { EcsTask, TaskLog } from "../../api/ecs";
import { changedAgo } from "../../lib/ago";
import { momentWords, taskLogAddress, taskTime } from "../../lib/ecs";
import { groupLinesPage } from "../../lib/logsPage";
import { Icon } from "../Icon";
import { FL_STATUS, FL_STATUS_DOT } from "../listLook";
import { B_NOTE, QUIET, SEG, SHINE } from "../look";
import { SmallTrouble } from "../nim/Said";
import { useRead } from "../useRead";
import { WrittenLines } from "../WrittenLines";

const ROW = "aa-ecs-task tw:border-t tw:border-line tw:first:border-t-0";
const FACE = [
  "aa-ecs-task-face tw:grid tw:grid-cols-[14em_minmax(0,1fr)_9em_9em_16px] tw:items-center tw:gap-4 tw:w-full",
  "tw:py-3 tw:px-4.5 tw:border-0 tw:bg-transparent tw:text-left tw:text-ink tw:font-sans tw:text-[.88rem]",
  "tw:cursor-pointer tw:hover:bg-paper",
].join(" ");
const BODY = "aa-ecs-task-body tw:flex tw:flex-col tw:gap-3 tw:px-4.5 tw:pt-1 tw:pb-4.5 tw:text-[.88rem] tw:[&_p]:m-0";
const FACT = "tw:text-muted tw:[&_code]:text-ink tw:[&_code]:text-[.82rem]";

function LogLines({ log }: { log: TaskLog }) {
  if (log.missing) return <p class={`${B_NOTE} aa-b-info`}>{log.missing}</p>;
  return (
    <WrittenLines
      lines={log.lines}
      label={`The last lines ${log.container} wrote`}
      box="aa-ecs-lines tw:overflow-x-auto"
    />
  );
}

/** The last lines a task wrote, a container at a time when it has several. */
function LastLines({ task }: { task: EcsTask }) {
  const [container, setContainer] = useState("");
  const read = useRead<TaskLog>(taskLogAddress(task, container));
  const log = read.data;
  const shown = container || log?.container || "";
  return (
    <div class="aa-ecs-last tw:flex tw:flex-col tw:gap-2">
      <div class="tw:flex tw:flex-wrap tw:items-center tw:gap-3">
        <h3 class="tw:m-0 tw:text-[.86rem] tw:font-semibold">Its last lines</h3>
        {task.containers.length > 1 ? (
          <fieldset class={SEG} aria-label="Container">
            {task.containers.map((name) => (
              <button
                key={name}
                type="button"
                class={name === shown ? "aa-on" : ""}
                aria-pressed={name === shown}
                onClick={() => setContainer(name)}
              >
                {name}
              </button>
            ))}
          </fieldset>
        ) : null}
        {log?.group ? (
          <a class="tw:ml-auto tw:text-[.82rem] tw:text-accent" href={groupLinesPage([log.group])}>
            {`All of ${log.group}`}
          </a>
        ) : null}
      </div>
      {read.reading && !log ? <p class={`${QUIET} ${SHINE}`}>Reading its lines…</p> : null}
      {read.error ? <SmallTrouble class={B_NOTE}>{read.error}</SmallTrouble> : null}
      {log ? <LogLines log={log} /> : null}
    </div>
  );
}

function when(task: EcsTask): string {
  if (task.is_stopped) return task.stopped ? `stopped ${changedAgo(task.stopped)}` : "stopped";
  return task.started ? `since ${momentWords(task.started)}` : "";
}

/** A task's line, open from the start with `startsOpen`; `label` names it when the tasks aren't one service's. */
export function TaskRow({ task, startsOpen = false, label }: { task: EcsTask; startsOpen?: boolean; label?: string }) {
  const [isOpen, setOpen] = useState(startsOpen);
  const said = [...task.exits, task.said].filter(Boolean);
  return (
    <li class={ROW}>
      <button type="button" class={FACE} aria-expanded={isOpen} onClick={() => setOpen(!isOpen)}>
        <span class={`${FL_STATUS} aa-tone-${task.tone || "idle"} tw:justify-self-start`}>
          <span class={FL_STATUS_DOT} aria-hidden="true" />
          {task.title}
        </span>
        <span class="tw:min-w-0 tw:truncate tw:font-mono tw:text-[.8rem]" title={task.id}>
          {label ?? task.id}
        </span>
        <span class="tw:text-muted tw:text-[.8rem]">{taskTime(task, Date.now())}</span>
        <span class="tw:text-muted tw:text-[.8rem]">{when(task)}</span>
        <span class="tw:text-muted tw:motion-safe:[transition:rotate_.25s_ease] tw:in-aria-expanded:rotate-180">
          <Icon of={ChevronDown} size={15} alone />
        </span>
      </button>
      {isOpen ? (
        <div class={BODY}>
          {task.means ? <p>{`${task.means}. ${task.fix ? `${task.fix}.` : ""}`}</p> : null}
          <p class={FACT}>
            <code>{task.definition}</code>
            {[task.size, task.zone, label ? task.id : ""].filter(Boolean).map((fact) => ` · ${fact}`)}
          </p>
          {said.length ? <p class={FACT}>{`ECS says: ${said.join(" · ")}`}</p> : null}
          <LastLines task={task} />
        </div>
      ) : null}
    </li>
  );
}
