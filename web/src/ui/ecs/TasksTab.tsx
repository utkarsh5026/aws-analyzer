/**
 * The Tasks tab: the tasks that failed first, then those running, then the ones that stopped as they should, each a line
 * that opens to why and to its last log lines. The one the address names (task=) is open from the start.
 */

import type { ComponentChildren } from "preact";
import type { EcsPage, EcsTask } from "../../api/ecs";
import { isFailed } from "../../lib/ecs";
import { FL_TABLE } from "../listLook";
import { OV_H, QUIET } from "../look";
import { TaskRow } from "./TaskRow";

interface GroupProps {
  title: string;
  tasks: EcsTask[];
  opened: string;
  children?: ComponentChildren;
}

function TaskGroup({ title, tasks, opened, children }: GroupProps) {
  if (!tasks.length) return null;
  return (
    <section class="aa-ecs-group" aria-label={title}>
      <h2 class={OV_H}>{`${title} · ${tasks.length}`}</h2>
      {children}
      <ul class={`${FL_TABLE} tw:m-0 tw:p-0 tw:list-none`}>
        {tasks.map((task) => (
          <TaskRow key={task.id} task={task} startsOpen={task.id === opened} />
        ))}
      </ul>
    </section>
  );
}

export function TasksTab({ page, opened }: { page: EcsPage; opened: string }) {
  const failed = page.tasks.filter(isFailed);
  const running = page.tasks.filter((task) => !task.is_stopped);
  const routine = page.tasks.filter((task) => task.is_stopped && !isFailed(task));
  const isForgotten = opened && !page.tasks.some((task) => task.id === opened);
  return (
    <>
      {isForgotten ? <p class={QUIET}>ECS no longer remembers the task this link was about.</p> : null}
      <TaskGroup title="Failed" tasks={failed} opened={opened} />
      <TaskGroup title="Running" tasks={running} opened={opened} />
      <TaskGroup title="Stopped as they should" tasks={routine} opened={opened} />
      {page.tasks.length ? null : <p class={QUIET}>No task is running, and none stopped lately.</p>}
      <p class={QUIET}>ECS forgets a stopped task after about an hour, so one that failed before then isn't here.</p>
    </>
  );
}
