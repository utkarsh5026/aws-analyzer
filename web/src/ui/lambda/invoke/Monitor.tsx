/**
 * The calls to a function side by side, as they happen: a sentence on how they stand, a row per call on one clock, and
 * beside them the log of the one picked, or of all of them as one stream. A call not sent yet can be taken back.
 */

import { Check, CircleDashed, Pencil, Play, X } from "lucide-preact";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import type { InvokeCall } from "../../../api/invoke";
import { JsonTree } from "../../../blocks/JsonTree";
import { formatEvent, shortRequest } from "../../../lib/invoke";
import {
  barOf,
  type Calls,
  type Clock,
  callTone,
  clockOf,
  isGuess,
  isUnanswered,
  onceAClick,
  oneStream,
  runOf,
  secondsWords,
  shownCall,
  standing,
  tookMs,
} from "../../../lib/invokeCalls";
import { levelBadge } from "../../../lib/logLines";
import { runPage } from "../../../lib/runPage";
import { JsonText } from "../../Coloured";
import { Icon } from "../../Icon";
import { LevelBadge } from "../../LogLook";
import { GHOST, OV_ENTER, QUIET, SEG, SPIN, SR } from "../../look";
import { LineBody, LOG_BOX, lineLevel, RunLog } from "../RunLog";

const TICK_MS = 200;
const PERCENT = 100;
const NEAR_THE_END_PX = 40;
const ANSWER_SHOWN_MOST = 4000;

const BOARD = [
  "aa-iv-board tw:grid tw:grid-cols-2 tw:h-[460px] tw:border tw:border-line tw:rounded-xl tw:bg-surface",
  "tw:overflow-hidden",
].join(" ");
const COLUMNS = "tw:grid tw:grid-cols-[18px_124px_minmax(0,1fr)_64px] tw:gap-2 tw:items-center tw:px-3.5";
const AXIS = `aa-iv-axis ${COLUMNS} tw:h-10 tw:flex-none tw:text-muted tw:text-[.74rem] tw:[border-bottom:1px_solid_var(--line)]`;
const ROW = [
  "aa-iv-row tw:w-full tw:h-9 tw:flex-none tw:border-0 tw:bg-transparent tw:text-ink tw:text-left tw:text-[.82rem]",
  "tw:cursor-pointer tw:hover:bg-paper tw:[&.aa-on]:bg-paper-2",
].join(" ");
const PART = "tw:absolute tw:top-0 tw:h-3 tw:min-w-[3px]";
const COLD = [
  `${PART} aa-iv-cold tw:rounded-l-[3px]`,
  "tw:[background:repeating-linear-gradient(135deg,var(--line-2)_0_3px,var(--paper-2)_3px_6px)]",
].join(" ");
const REST = [
  `${PART} aa-iv-bar tw:rounded-[3px] tw:[background:color-mix(in_srgb,var(--ink)_60%,var(--surface))]`,
  "tw:[&.aa-going]:bg-ink tw:[&.aa-going]:rounded-r-none tw:[&.aa-tone-bad]:bg-bad",
].join(" ");
const SIDE_HEAD = [
  "aa-iv-head tw:flex tw:flex-none tw:items-center tw:gap-2.5 tw:h-10 tw:px-3.5 tw:text-[.84rem]",
  "tw:[border-bottom:1px_solid_var(--line)]",
].join(" ");
const SIDE_FOOT = [
  "aa-iv-foot tw:flex tw:flex-none tw:items-center tw:gap-2 tw:min-h-11 tw:px-3.5 tw:text-[.8rem] tw:text-muted",
  "tw:[border-top:1px_solid_var(--line)]",
].join(" ");
const LOG_FILLS =
  "tw:flex-1 tw:min-h-0 tw:flex tw:flex-col tw:[&_.aa-log-box]:border-0 tw:[&_.aa-log-box]:rounded-none";
const STREAM_LINE = [
  "aa-iv-line tw:grid tw:grid-cols-[4.4em_minmax(0,8.5em)_5.4em_minmax(0,1fr)] tw:gap-2.5 tw:py-px tw:px-3 tw:font-mono",
  "tw:text-[.76rem] tw:leading-[1.6] tw:[&.aa-log-lv-error]:bg-bad-soft",
].join(" ");
const WHOSE = [
  "aa-iv-whose tw:self-start tw:mt-px tw:px-1.5 tw:border tw:border-line-2 tw:rounded-sm tw:bg-surface tw:text-ink",
  "tw:font-sans tw:text-[.72rem] tw:truncate tw:cursor-pointer tw:hover:border-accent",
].join(" ");
const SHOWN = "tw:flex-1 tw:min-h-0 tw:m-0 tw:overflow-auto tw:bg-paper tw:py-2.5 tw:px-3.5";
const PRE = "tw:m-0 tw:[font:.78rem/1.6_var(--mono)] tw:whitespace-pre-wrap tw:[overflow-wrap:anywhere]";

/** The server's time, moving while any call is under way. */
function useNow(calls: Calls): number {
  const isMoving = calls.list.some(isUnanswered);
  const [clock, setClock] = useState(Date.now());
  useEffect(() => {
    setClock(Date.now());
    if (!isMoving) return;
    const timer = setInterval(() => setClock(Date.now()), TICK_MS);
    return () => clearInterval(timer);
  }, [isMoving, calls]);
  return clock + calls.skew;
}

function percent(share: number): string {
  return `${share * PERCENT}%`;
}

function StateMark({ call }: { call: InvokeCall }) {
  if (call.state === "running") return <span class={SPIN} aria-hidden="true" />;
  if (call.state === "waiting") return <Icon of={CircleDashed} alone />;
  if (call.state === "cancelled") return <Icon of={X} alone />;
  const isBad = callTone(call) === "bad";
  return (
    <span class={isBad ? "tw:text-bad" : "tw:text-ok"}>
      <Icon of={isBad ? X : Check} alone />
    </span>
  );
}

function stateWords(call: InvokeCall): string {
  if (call.state === "waiting") return "waiting";
  if (call.state === "cancelled") return "not sent";
  if (call.state === "running") return "running";
  if (callTone(call) === "bad") return "failed";
  return call.dry_run ? "allowed" : "worked";
}

function Track({ call, clock, now }: { call: InvokeCall; clock: Clock | null; now: number }) {
  const bar = clock && barOf(call, clock, now);
  if (!bar) {
    const sent = call.sent_at ? `at ${new Date(call.sent_at).toLocaleTimeString()}` : "";
    return <span class="tw:text-muted tw:text-[.76rem]">{sent}</span>;
  }
  const tone = call.state === "running" ? " aa-going" : ` aa-tone-${callTone(call)}`;
  return (
    <span class="tw:relative tw:h-3">
      {bar.cold ? <span class={COLD} style={{ left: percent(bar.left), width: percent(bar.cold) }} /> : null}
      <span class={`${REST}${tone}`} style={{ left: percent(bar.left + bar.cold), width: percent(bar.rest) }} />
    </span>
  );
}

function Row(props: { call: InvokeCall; clock: Clock | null; now: number; isOn: boolean; onPick: () => void }) {
  const { call, now } = props;
  const took = tookMs(call, now);
  const isBad = callTone(call) === "bad";
  return (
    <button
      type="button"
      class={`${ROW} ${COLUMNS}${props.isOn ? " aa-on" : ""}${isBad ? " aa-bad" : ""}`}
      aria-pressed={props.isOn}
      onClick={props.onPick}
    >
      <StateMark call={call} />
      <span class={`tw:truncate tw:font-medium ${isBad ? "tw:text-bad" : ""}`} title={call.label}>
        <small class="tw:mr-1.5 tw:text-muted tw:font-normal">{call.number}</small>
        {call.label}
        <span class={SR}>{` ${stateWords(call)}`}</span>
      </span>
      <Track call={call} clock={props.clock} now={now} />
      <span class={`tw:text-right ${isBad ? "tw:text-bad" : "tw:text-muted"}`}>
        {took === null ? stateWords(call) : secondsWords(took)}
      </span>
    </button>
  );
}

function Axis({ clock }: { clock: Clock | null }) {
  return (
    <div class={AXIS} aria-hidden="true">
      <span />
      <span>Input</span>
      <span class="tw:relative tw:h-4 tw:leading-4">
        {clock?.ticks.map((tick) => (
          <span
            key={tick}
            class={`tw:absolute tw:whitespace-nowrap${tick ? " tw:-translate-x-1/2" : ""}`}
            style={{ left: percent((tick * 1000) / clock.length) }}
          >
            {`${tick} s`}
          </span>
        ))}
      </span>
      <span class="tw:text-right">Took</span>
    </div>
  );
}

function Rows(props: { calls: Calls; now: number; shown: InvokeCall | null; onPick: (number: number | null) => void }) {
  const { calls, now, shown } = props;
  const clock = clockOf(calls.list, now);
  const running = calls.list.filter((call) => call.state === "running").length;
  return (
    <div class="tw:flex tw:flex-col tw:min-w-0 tw:min-h-0 tw:[border-right:1px_solid_var(--line)]">
      <Axis clock={clock} />
      {calls.list.length > 1 ? (
        <button
          type="button"
          class={`${ROW} aa-iv-together tw:flex tw:items-center tw:pl-10 tw:pr-3.5 tw:font-medium tw:[border-bottom:1px_solid_var(--line)]${shown ? "" : " aa-on"}`}
          aria-pressed={!shown}
          onClick={() => props.onPick(null)}
        >
          All calls together
          <span class="tw:ml-auto tw:text-muted tw:font-normal">{running ? `${running} running` : ""}</span>
        </button>
      ) : null}
      <div class="tw:flex-1 tw:min-h-0 tw:flex tw:flex-col tw:overflow-auto tw:py-1">
        {[...calls.list].reverse().map((call) => (
          <Row
            key={call.number}
            call={call}
            clock={clock}
            now={now}
            isOn={call === shown}
            onPick={() => props.onPick(call.number)}
          />
        ))}
      </div>
    </div>
  );
}

/** Every call's lines as they come, kept at the newest unless the reader scrolled up. */
function Stream({ calls, onPick }: { calls: InvokeCall[]; onPick: (number: number) => void }) {
  const lines = useMemo(() => oneStream(calls), [calls]);
  const box = useRef<HTMLOListElement>(null);
  const isAtEnd = useRef(true);
  const first = Date.parse(calls.find((call) => call.sent_at)?.sent_at ?? "");
  useLayoutEffect(() => {
    if (box.current && isAtEnd.current) box.current.scrollTop = box.current.scrollHeight;
  }, [lines]);
  if (!lines.length) {
    return <p class={`${QUIET} ${SHOWN}`}>No lines yet: CloudWatch shows them a few seconds after they're written.</p>;
  }
  return (
    <div class={LOG_FILLS}>
      <div class={LOG_BOX}>
        <ol
          ref={box}
          class="aa-iv-stream tw:flex-1 tw:min-h-0 tw:m-0 tw:py-1.5 tw:px-0 tw:overflow-auto tw:list-none"
          onScroll={(event) => {
            const at = event.currentTarget;
            isAtEnd.current = at.scrollHeight - at.scrollTop - at.clientHeight < NEAR_THE_END_PX;
          }}
        >
          {lines.map(({ key, call, line }) => (
            <li key={key} class={`${STREAM_LINE} aa-log-lv-${lineLevel(line) || "plain"}`}>
              <span class="tw:text-muted tw:text-right tw:whitespace-nowrap">
                {secondsWords(Math.max(0, Date.parse(line.time) - first))}
              </span>
              <button type="button" class={WHOSE} title={`Only ${call.label}`} onClick={() => onPick(call.number)}>
                {`${call.number} ${call.label}`}
              </button>
              <span class="tw:self-start tw:mt-px tw:leading-none">
                <LevelBadge level={lineLevel(line)} word={levelBadge(line)} />
              </span>
              <span class="tw:min-w-0">
                <LineBody line={line} />
              </span>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}

type View = "log" | "input" | "returned";
const VIEWS: { key: View; label: string }[] = [
  { key: "log", label: "Log" },
  { key: "input", label: "Input" },
  { key: "returned", label: "Returned" },
];

function noLogWords(call: InvokeCall): string {
  if (call.dry_run) return "A dry run runs nothing, so it logs nothing.";
  if (call.state === "waiting") return "Waiting for its turn: it's sent as soon as another call answers.";
  if (call.state === "cancelled") return "It was never sent.";
  if (call.state === "running")
    return "Waiting for its log: CloudWatch shows a run's lines a few seconds after they're written, and the whole run comes with the answer.";
  return "Its lines couldn't be read.";
}

function OneLog({ call }: { call: InvokeCall }) {
  const run = runOf(call);
  if (!run) return <p class={`${QUIET} ${SHOWN}`}>{noLogWords(call)}</p>;
  return (
    <div class={`${LOG_FILLS} aa-iv-log`}>
      <RunLog key={`${call.number}|${call.state}`} run={run} />
    </div>
  );
}

function Returned({ call }: { call: InvokeCall }) {
  const page = call.page;
  if (!page) {
    const words = isUnanswered(call) ? "Nothing yet: it answers when it finishes." : "Nothing.";
    return <p class={`${QUIET} ${SHOWN}`}>{words}</p>;
  }
  if (page.answer_is_json && page.answer !== null) {
    return (
      <div class={`${SHOWN} aa-iv-answer`}>
        <JsonTree value={page.answer} />
      </div>
    );
  }
  const text = typeof page.answer === "string" ? page.answer : "";
  return (
    <div class={`${SHOWN} aa-iv-answer`}>
      <pre class={PRE}>{text ? text.slice(0, ANSWER_SHOWN_MOST) : "Nothing."}</pre>
    </div>
  );
}

/** What can be done with one call, or taken back before it's sent. */
export interface CallActions {
  onEdit: (call: InvokeCall) => void;
  onAgain: (call: InvokeCall) => void;
  onTakeBack: (call: InvokeCall) => void;
}

function CallFoot({
  call,
  name,
  calls,
  actions,
}: {
  call: InvokeCall;
  name: string;
  calls: Calls;
  actions: CallActions;
}) {
  const page = call.page;
  const hasPage = page?.run && page.started && page.request_id;
  return (
    <div class={SIDE_FOOT}>
      <span class="tw:mr-auto">
        {isGuess(call, calls.list) ? "Most likely its lines: Lambda says for sure when it answers" : ""}
      </span>
      {call.state === "waiting" ? (
        <button type="button" class={`${GHOST} aa-iv-takeback`} onClick={() => actions.onTakeBack(call)}>
          <Icon of={X} size={13} />
          Don't send it
        </button>
      ) : null}
      <button type="button" class={`${GHOST} aa-iv-edit`} onClick={() => actions.onEdit(call)}>
        <Icon of={Pencil} size={12} />
        Edit its input
      </button>
      <button type="button" class={`${GHOST} aa-iv-again`} onClick={onceAClick(() => actions.onAgain(call))}>
        <Icon of={Play} size={12} />
        Invoke again
      </button>
      {hasPage ? (
        <a class={GHOST} href={runPage(name, page.request_id, page.started ?? "", page.region)}>
          Open the run
        </a>
      ) : null}
    </div>
  );
}

function OneCall(props: { call: InvokeCall; name: string; calls: Calls; actions: CallActions }) {
  const { call } = props;
  const [view, setView] = useState<View>("log");
  const request = call.page?.request_id;
  return (
    <>
      <div class={SIDE_HEAD}>
        <strong class="tw:truncate tw:font-semibold">{`${call.number} · ${call.label}`}</strong>
        <span class="tw:text-muted tw:whitespace-nowrap">
          {[stateWords(call), call.qualifier, request ? `request ${shortRequest(request)}` : ""]
            .filter(Boolean)
            .join(" · ")}
        </span>
        <fieldset class={`${SEG} tw:ml-auto!`}>
          <legend class={SR}>What to show</legend>
          {VIEWS.map((each) => (
            <button
              key={each.key}
              type="button"
              class={each.key === view ? "aa-on" : ""}
              aria-pressed={each.key === view}
              onClick={() => setView(each.key)}
            >
              {each.label}
            </button>
          ))}
        </fieldset>
      </div>
      {call.notes.map((note) => (
        <p
          key={note.text}
          class={`tw:m-0 tw:py-2 tw:px-3.5 tw:text-[.8rem] ${note.level === "warn" ? "tw:text-bad" : "tw:text-muted"}`}
        >
          {note.text}
        </p>
      ))}
      {view === "log" ? <OneLog call={call} /> : null}
      {view === "input" ? (
        <div class={`${SHOWN} aa-iv-sent`}>
          <pre class={PRE}>
            <JsonText text={formatEvent(call.event.trim() || "{}")} />
          </pre>
        </div>
      ) : null}
      {view === "returned" ? <Returned call={call} /> : null}
      <CallFoot {...props} />
    </>
  );
}

function Standing({
  calls,
  now,
  timeout,
  onClear,
}: {
  calls: Calls;
  now: number;
  timeout: number;
  onClear: () => void;
}) {
  const said = standing(calls.list, now, timeout);
  const isAnyOver = calls.list.some((call) => !isUnanswered(call));
  const isFull = calls.list.some((call) => call.state === "waiting");
  const rest = [said.rest, isFull ? `${calls.atOnce} run at once` : ""].filter(Boolean).join(" · ");
  return (
    <div class="aa-iv-standing-now tw:flex tw:items-end tw:gap-4">
      <div class="tw:min-w-0">
        <div role="status">
          <h2 class="tw:m-0 tw:text-[1.5rem] tw:leading-tight tw:font-semibold tw:tracking-[-.02em]">
            {said.headline}
          </h2>
        </div>
        <p class="tw:mt-1 tw:mb-0 tw:min-h-[1.5em] tw:text-muted tw:text-[.9rem]">
          {said.failure ? <span class="tw:text-bad">{said.failure}</span> : null}
          {said.failure && rest ? " · " : null}
          {rest}
        </p>
      </div>
      {isAnyOver ? (
        <button type="button" class={`${GHOST} aa-iv-clear tw:ml-auto`} onClick={onClear}>
          Clear finished
        </button>
      ) : null}
    </div>
  );
}

interface MonitorProps {
  name: string;
  calls: Calls;
  timeout: number;
  /** The number of the call picked; null for none. */
  picked: number | null;
  onPick: (number: number | null) => void;
  onClear: () => void;
  actions: CallActions;
}

export function Monitor(props: MonitorProps) {
  const { calls, onPick } = props;
  const now = useNow(calls);
  const shown = shownCall(calls.list, props.picked);
  return (
    <section class={`aa-iv-monitor tw:flex tw:flex-col tw:gap-3 ${OV_ENTER}`} aria-label="Your calls">
      <Standing calls={calls} now={now} timeout={props.timeout} onClear={props.onClear} />
      <div class={BOARD}>
        <Rows calls={calls} now={now} shown={shown} onPick={onPick} />
        <div class="tw:flex tw:flex-col tw:min-w-0 tw:min-h-0">
          {shown ? (
            <OneCall key={shown.number} call={shown} name={props.name} calls={calls} actions={props.actions} />
          ) : (
            <>
              <div class={SIDE_HEAD}>
                <strong class="tw:font-semibold">All calls</strong>
                <span class="tw:text-muted">newest line at the bottom</span>
              </div>
              <Stream calls={calls.list} onPick={onPick} />
              <div class={SIDE_FOOT}>Click a name to see only that call</div>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
