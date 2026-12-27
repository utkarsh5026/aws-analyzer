/**
 * The agent's sessions beside the one open: what needs you first, then the ones at work with what each is doing now,
 * then the finished ones with how their answer begins. A click opens one, New session starts another while the others
 * go on, and the trash can forgets one on its second click. Under them, what today's questions cost together, of a limit
 * that can be changed there.
 */

import { Check, CircleAlert, Clock, Hourglass, Pencil, Plus, Square, Trash2 } from "lucide-preact";
import { useEffect, useState } from "preact/hooks";
import { agentDay, refreshSessions, sessions, takeSessions } from "../../agentSessions";
import { type AgentDay, deleteSession, type SessionLine, type SessionState, setDayLimit } from "../../api/agent";
import { seconds } from "../../lib/agent";
import {
  dayWords,
  groupSessions,
  readLimit,
  type SessionGroup,
  sessionAddress,
  underTitle,
} from "../../lib/agentSessions";
import { Icon } from "../Icon";
import { GHOST, SPIN } from "../look";

const RAIL = [
  "aa-as-rail tw:sticky tw:top-[calc(var(--bar)_+_16px)] tw:self-start tw:flex tw:flex-col tw:gap-5 tw:min-w-0",
  "tw:max-h-[calc(100vh_-_var(--bar)_-_32px)]",
].join(" ");
const NEW = [
  "aa-as-new tw:flex tw:items-center tw:justify-center tw:h-9 tw:rounded-lg tw:border tw:border-line-2 tw:bg-surface",
  "tw:text-ink tw:text-[.88rem] tw:font-medium tw:no-underline tw:hover:border-accent",
  "tw:[&.aa-on]:border-accent tw:[&.aa-on]:bg-accent-soft tw:[&.aa-on]:text-accent-deep",
].join(" ");
const LISTS = "tw:flex tw:flex-col tw:gap-5 tw:min-h-0 tw:overflow-y-auto tw:[scrollbar-width:thin]";
const GROUP = "tw:m-0 tw:mb-1 tw:px-2.5 tw:text-[.78rem] tw:font-medium tw:text-muted";
const ROW = [
  "aa-as-row tw:relative tw:grid tw:grid-cols-[18px_minmax(0,1fr)] tw:gap-x-2 tw:py-2 tw:px-2.5 tw:rounded-lg",
  "tw:hover:bg-paper-2 tw:[&.aa-on]:bg-accent-soft tw:[&.aa-needs-you]:bg-warn-soft",
  "tw:[&.aa-on.aa-needs-you]:[box-shadow:inset_0_0_0_1px_var(--warn)]",
].join(" ");
const OPEN = [
  "aa-as-open tw:line-clamp-2 tw:text-ink tw:text-[.88rem] tw:leading-[1.35] tw:font-medium tw:no-underline",
  "tw:after:content-[''] tw:after:absolute tw:after:inset-0 tw:after:rounded-lg",
  "tw:focus-visible:[outline:none] tw:focus-visible:after:[outline:2px_solid_var(--focus)]",
  "tw:[.aa-as-row:hover_&]:pr-6 tw:[.aa-as-row:focus-within_&]:pr-6",
].join(" ");
const MORE = "aa-as-more tw:block tw:mt-0.5 tw:truncate tw:text-[.79rem] tw:text-muted";
const DELETE = [
  "aa-as-delete tw:absolute tw:right-1.5 tw:top-1.5 tw:z-1 tw:inline-flex tw:items-center tw:h-6 tw:px-1.5 tw:border-0",
  "tw:rounded-md tw:[background:none] tw:text-muted tw:text-[.76rem] tw:cursor-pointer tw:opacity-0",
  "tw:hover:text-bad tw:[.aa-as-row:hover_&]:opacity-100 tw:focus-visible:opacity-100",
  "tw:[&.aa-sure]:opacity-100 tw:[&.aa-sure]:bg-bad-soft tw:[&.aa-sure]:text-bad",
].join(" ");
const DAY = "aa-as-day tw:px-2.5 tw:text-[.79rem] tw:text-muted";
const SURE_MS = 3000;
const MARK_SIZE = 15;

const STATE_WORDS: Record<SessionState, string> = {
  queued: "Waiting its turn",
  working: "Working",
  needs_you: "Needs your choice",
  done: "Answered",
  failed: "Couldn't answer",
  stopped: "Stopped",
};

/** How a session stands, as an icon with its words for a screen reader. */
function StateMark({ state }: { state: SessionState }) {
  const drawing = {
    queued: <Clock size={MARK_SIZE} class="tw:text-muted" aria-hidden="true" />,
    working: <span class={SPIN} aria-hidden="true" />,
    needs_you: <Hourglass size={MARK_SIZE} class="tw:text-warn" aria-hidden="true" />,
    done: <Check size={MARK_SIZE} class="tw:text-ok" aria-hidden="true" />,
    failed: <CircleAlert size={MARK_SIZE} class="tw:text-bad" aria-hidden="true" />,
    stopped: <Square size={MARK_SIZE} class="tw:text-muted" aria-hidden="true" />,
  }[state];
  return (
    <span class="tw:mt-[3px]" role="img" aria-label={STATE_WORDS[state]} title={STATE_WORDS[state]}>
      {drawing}
    </span>
  );
}

/** Forgets a session: asks to be sure first, for a few seconds. */
function DeleteButton({ session, onDeleted }: { session: SessionLine; onDeleted: () => void }) {
  const [isSure, setSure] = useState(false);
  useEffect(() => {
    if (!isSure) return;
    const timer = setTimeout(() => setSure(false), SURE_MS);
    return () => clearTimeout(timer);
  }, [isSure]);

  const click = async () => {
    if (!isSure) return setSure(true);
    try {
      takeSessions(await deleteSession(session.id));
      onDeleted();
    } catch {
      void refreshSessions();
    }
  };
  return (
    <button
      type="button"
      class={`${DELETE}${isSure ? " aa-sure" : ""}`}
      aria-label={isSure ? `Delete ${session.title} for good` : `Delete ${session.title}`}
      title="Delete this session"
      onClick={click}
    >
      {isSure ? "Delete?" : <Icon of={Trash2} alone size={14} />}
    </button>
  );
}

function Row({ session, isOpen, onDeleted }: { session: SessionLine; isOpen: boolean; onDeleted: () => void }) {
  const isWorking = session.state === "working";
  const under = underTitle(session);
  const marks = `${isOpen ? " aa-on" : ""}${session.state === "needs_you" ? " aa-needs-you" : ""}`;
  return (
    <li class={`${ROW}${marks}`}>
      <StateMark state={session.state} />
      <div class="tw:min-w-0">
        <a
          class={OPEN}
          href={sessionAddress(session.id)}
          aria-current={isOpen ? "page" : undefined}
          title={session.title}
        >
          {session.title}
        </a>
        {under || isWorking ? (
          <span class={MORE} title={under}>
            {isWorking ? (
              <span class="tw:[font-variant-numeric:tabular-nums]">{seconds(session.seconds)} · </span>
            ) : null}
            {under}
          </span>
        ) : null}
      </div>
      <DeleteButton session={session} onDeleted={onDeleted} />
    </li>
  );
}

function Group({ group, open, onDeleted }: { group: SessionGroup; open: string; onDeleted: (id: string) => void }) {
  return (
    <section class={`aa-as-${group.key}`} aria-label={group.title}>
      <h2 class={GROUP}>
        {group.title} <span class="tw:font-normal">{group.sessions.length}</span>
      </h2>
      <ul class="tw:m-0 tw:p-0 tw:list-none tw:flex tw:flex-col tw:gap-0.5">
        {group.sessions.map((session) => (
          <Row
            key={session.id}
            session={session}
            isOpen={session.id === open}
            onDeleted={() => onDeleted(session.id)}
          />
        ))}
      </ul>
    </section>
  );
}

/** What today's questions cost, of a limit a click changes. */
function Day({ day }: { day: AgentDay }) {
  const [typed, setTyped] = useState<string | null>(null);
  const limit = typed === null ? null : readLimit(typed);
  const save = async (event: Event) => {
    event.preventDefault();
    if (limit === null) return;
    try {
      agentDay.value = await setDayLimit(limit);
      setTyped(null);
    } catch {
      void refreshSessions();
    }
  };
  if (typed !== null) {
    return (
      <form class={`${DAY} tw:flex tw:items-center tw:gap-2`} onSubmit={save}>
        <label class="tw:flex tw:items-center tw:gap-1">
          Up to $
          <input
            class="tw:w-14 tw:h-6 tw:px-1.5 tw:border tw:border-line-2 tw:rounded-md tw:bg-page tw:text-ink"
            inputMode="decimal"
            value={typed}
            ref={(box) => box?.focus()}
            onInput={(event) => setTyped(event.currentTarget.value)}
            onKeyDown={(event) => (event.key === "Escape" ? setTyped(null) : undefined)}
          />
          a day
        </label>
        <button type="submit" class={GHOST} disabled={limit === null}>
          Save
        </button>
      </form>
    );
  }
  return (
    <p class={`${DAY} tw:m-0`} title="Every session's questions together, counted since the server started today">
      {dayWords(day)}
      <button
        type="button"
        class="tw:inline-flex tw:align-middle tw:p-1 tw:border-0 tw:[background:none] tw:text-muted tw:cursor-pointer tw:hover:text-accent"
        aria-label="Change the day's limit"
        title="Change the day's limit"
        onClick={() => setTyped(String(day.usd_limit))}
      >
        <Icon of={Pencil} alone size={12} />
      </button>
    </p>
  );
}

/** The sessions, `open` the one shown ('' for a new one); `onDeleted` hears the ID of one that was forgotten. */
export function SessionList({ open, onDeleted }: { open: string; onDeleted: (id: string) => void }) {
  const listed = sessions.value ?? [];
  const day = agentDay.value;
  return (
    <nav class={RAIL} aria-label="The agent's sessions">
      <a class={`${NEW}${open ? "" : " aa-on"}`} href={sessionAddress("")} aria-current={open ? undefined : "page"}>
        <Icon of={Plus} /> New session
      </a>
      <div class={LISTS}>
        {groupSessions(listed).map((group) => (
          <Group key={group.key} group={group} open={open} onDeleted={onDeleted} />
        ))}
      </div>
      {day ? <Day day={day} /> : null}
    </nav>
  );
}
