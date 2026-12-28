/**
 * The Invoke tab of a Lambda function's page (server/lambda_invoke.py): run the function once with an event and see
 * how it went. The composer offers the events its own runs logged, ones shaped like what calls it and the usual
 * samples, an editor that says whether the event can be sent (or a .json file picked or dropped on it), what to run ($LATEST, an alias or a version) and a dry
 * run. The call is a job: while it runs, the lines of the runs that began since it was sent arrive from the log every
 * couple of seconds; then the call itself, as the Overview draws a function: a verdict, a strip of numbers, where its
 * time went, its run's lines, the fixes and checks it passed, and beside them what it returned, the call's facts with
 * the AWS CLI command that makes it, and the calls made this session. Opened from a step of a Step Functions execution
 * (its address names it), it starts from the event that step sent and compares then with now (FromExecution.tsx). The event is kept per function in localStorage.
 */

import { CircleAlert, Play, RotateCcw, ShieldCheck, Upload } from "lucide-preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { type Following, followJobEvents } from "../../api/events";
import {
  type InvokeNote,
  type InvokePage,
  type InvokeSetup,
  invokeAccessAddress,
  type LiveLines,
  type Sent,
  setupAddress,
  startInvoke,
} from "../../api/invoke";
import type { StepEvent } from "../../api/stepfunctions";
import type { RunInfo, Service } from "../../api/types";
import { ActionsContext, CopyButton } from "../../blocks/actions";
import { JsonTree } from "../../blocks/JsonTree";
import type { Action } from "../../blocks/types";
import {
  byteWords,
  checkEvent,
  eventFileProblem,
  eventFileText,
  firstEvent,
  formatEvent,
  keepEvent,
  keptEvent,
  type MadeCall,
  madeCall,
  shareOf,
  shortRequest,
  timeSplit,
  withCall,
} from "../../lib/invoke";
import { isSameEvent, openingQualifier, qualifierNote, stepEventAddress } from "../../lib/invokeAgain";
import { actionLabel, overviewActionRoute } from "../../lib/overview";
import { ERRORS_TAB, functionPage, LOGS_TAB, pageForAction } from "../../lib/pages";
import { dollars } from "../../lib/performance";
import { mergeRuns, runTime } from "../../lib/runs";
import { useFollowedHere } from "../../notifications";
import { CodeText } from "../Coloured";
import { Icon } from "../Icon";
import { JobCheck, type JobChecking, TryAnyway, useJobCheck } from "../JobCheck";
import { JsonEditor } from "../JsonEditor";
import { B_NOTE, CHIP, GHOST, OV, OV_ENTER, OV_PANEL, OV_PANEL_HEAD, QUIET, SPIN, SR } from "../look";
import { Trouble } from "../nim/Said";
import {
  BUTTON,
  Counted,
  METER,
  METER_FILL,
  Fixes as SharedFixes,
  STRIP,
  Stat,
  type VerdictLink,
  VerdictPanel,
  whole,
} from "../overview/Parts";
import { Waiting } from "../scenes/Scene";
import { useRead } from "../useRead";
import { Origin, ThenNow } from "./FromExecution";
import { RunLog } from "./RunLog";

const TICK_MS = 100;
const MS_PER_SECOND = 1000;
const PERCENT = 100;
const TIGHT = 0.8;
const ANSWER_SHOWN_MOST = 4000;

const COMPOSER = `${OV_PANEL} aa-iv-composer tw:grid tw:grid-cols-[minmax(0,1fr)_230px] tw:gap-4.5`;
const EVENTS = "aa-iv-events tw:border-0 tw:p-0 tw:mx-0 tw:mt-0 tw:flex tw:flex-wrap tw:gap-1.5 tw:mb-2.5";
const EDITOR_LINE = "aa-iv-check tw:flex tw:items-center tw:gap-2 tw:mt-1.5 tw:text-[.8rem] tw:text-muted";
const RUN_SIDE = "aa-iv-run tw:flex tw:flex-col tw:gap-3 tw:text-[.84rem]";
const PICK = [
  "aa-iv-pick tw:w-full tw:py-1.5 tw:px-2 tw:border tw:border-line-2 tw:rounded-lg tw:bg-surface tw:text-ink",
  "tw:text-[.84rem]",
].join(" ");
const WARNING = [
  "aa-iv-warning tw:flex tw:gap-2 tw:items-start tw:m-0 tw:py-2 tw:px-2.5 tw:rounded-lg tw:text-[.8rem]",
  "tw:bg-warn-soft tw:text-ink tw:[&_svg]:text-warn tw:[&_svg]:flex-none tw:[&_svg]:mt-0.5",
].join(" ");
const GO = `${BUTTON} aa-primary aa-iv-go tw:justify-center tw:py-2 tw:disabled:opacity-50 tw:disabled:cursor-default`;
const LIVE = `${OV_PANEL} aa-iv-live tw:flex tw:flex-col tw:gap-3`;
const SPLIT = "aa-iv-split tw:flex tw:h-3 tw:gap-0.5 tw:my-2.5 tw:rounded-md tw:overflow-hidden";
const SPLIT_PART = [
  "aa-iv-part tw:h-full tw:min-w-[3px] tw:[transform-origin:left]",
  "tw:motion-safe:[animation:aa-grow-right_.9s_cubic-bezier(.2,.7,.2,1)_both]",
  "tw:[&.aa-iv-trip]:bg-line-2 tw:[&.aa-iv-start]:[background:color-mix(in_srgb,var(--accent)_45%,var(--line-2))]",
  "tw:[&.aa-iv-handler]:bg-accent tw:[.aa-tone-bad_&.aa-iv-handler]:bg-bad",
].join(" ");
const SPLIT_KEYS = "aa-iv-keys tw:flex tw:flex-wrap tw:gap-x-4 tw:gap-y-1 tw:m-0 tw:p-0 tw:list-none tw:text-[.8rem]";
const SIDE = `aa-iv-side tw:flex tw:flex-col tw:gap-3.5 tw:sticky tw:top-3 ${OV_ENTER}`;
const FACTS = [
  "aa-iv-facts tw:grid tw:grid-cols-[auto_minmax(0,1fr)] tw:gap-x-3 tw:gap-y-1 tw:m-0 tw:text-[.82rem]",
  "tw:[&_dt]:text-muted tw:[&_dd]:m-0 tw:[&_dd]:[overflow-wrap:anywhere] tw:[&_dd]:font-mono tw:[&_dd]:text-[.78rem]",
].join(" ");
const COMMAND = [
  "aa-iv-command tw:my-2 tw:mx-0 tw:py-2 tw:px-2.5 tw:rounded-lg tw:bg-paper tw:border tw:border-line",
  "tw:[font:.74rem/1.5_var(--mono)] tw:whitespace-pre-wrap tw:[overflow-wrap:anywhere]",
].join(" ");
const CALLS = [
  "aa-iv-calls tw:flex tw:flex-col tw:gap-1 tw:m-0 tw:p-0 tw:list-none tw:[&_button]:w-full tw:[&_button]:text-left",
  "tw:[&_button]:grid tw:[&_button]:grid-cols-[10px_minmax(0,1fr)_auto] tw:[&_button]:gap-2 tw:[&_button]:items-center",
  "tw:[&_button]:py-1.5 tw:[&_button]:px-2 tw:[&_button]:rounded-md tw:[&_button]:border-0",
  "tw:[&_button]:[background:none] tw:[&_button]:text-ink tw:[&_button]:text-[.8rem] tw:[&_button]:cursor-pointer",
  "tw:[&_button:hover]:bg-paper",
].join(" ");
const DOT = [
  "aa-iv-dot tw:w-2 tw:h-2 tw:rounded-full tw:bg-muted tw:[&.aa-tone-ok]:bg-ok tw:[&.aa-tone-bad]:bg-bad",
  "tw:[&.aa-tone-warn]:bg-warn",
].join(" ");

/** The calls made on this page this session, per function, newest first: they outlive a move to another tab. */
const callsMade = new Map<string, MadeCall[]>();

function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** Where the call is: nothing sent yet, under way (with what's arrived from its log), or answered. */
interface CallState {
  phase: "idle" | "running" | "done";
  sent: Sent | null;
  runs: RunInfo[];
  page: InvokePage | null;
  notes: InvokeNote[];
  startedAt: number;
  /** The job that makes the call, '' before there's one. */
  job: string;
}

const IDLE: CallState = { phase: "idle", sent: null, runs: [], page: null, notes: [], startedAt: 0, job: "" };

function useElapsed(isRunning: boolean, since: number): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!isRunning) return;
    const timer = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(timer);
  }, [isRunning]);
  return isRunning ? Math.max(0, now - since) : 0;
}

/** Makes the call and follows its job; the state it's in, and `call` to make one. */
function useCall(name: string, onAnswered: (page: InvokePage) => void) {
  const [state, setState] = useState<CallState>(IDLE);
  const following = useRef<Following | null>(null);
  useEffect(() => () => following.current?.close(), []);
  useFollowedHere(state.job && `invoke|${state.job}`);

  const call = async (event: string, qualifier: string, dryRun: boolean) => {
    following.current?.close();
    setState({ ...IDLE, phase: "running", startedAt: Date.now() });
    let job = "";
    try {
      job = await startInvoke(name, { event, qualifier, dry_run: dryRun });
    } catch (problem) {
      const text = problem instanceof Error ? problem.message : String(problem);
      setState({ ...IDLE, phase: "done", notes: [{ text, level: "warn" }] });
      return;
    }
    setState((now) => ({ ...now, job }));
    following.current = followJobEvents(
      job,
      {
        sent: (data) => setState((now) => ({ ...now, sent: data as Sent })),
        lines: (data) => setState((now) => ({ ...now, runs: mergeRuns(now.runs, (data as LiveLines).runs) })),
        note: (data) => setState((now) => ({ ...now, notes: [...now.notes, data as InvokeNote] })),
        invoked: (data) => {
          const page = (data as { page: InvokePage }).page;
          setState((now) => ({ ...now, page }));
          onAnswered(page);
        },
        done: () => setState((now) => ({ ...now, phase: "done" })),
      },
      () => setState((now) => ({ ...now, phase: "done", notes: [...now.notes, LOST] })),
    );
  };
  return { state, call };
}

const LOST: InvokeNote = {
  text: "Lost touch with the server while the call ran: it may have finished. Its run is in the Logs tab.",
  level: "warn",
};

function EventChips({ setup, onPick }: { setup: InvokeSetup; onPick: (event: string) => void }) {
  return (
    <fieldset class={EVENTS}>
      <legend class={SR}>Start from</legend>
      {setup.events.map((each) => (
        <button
          key={each.label}
          type="button"
          class={`${CHIP} aa-iv-event${each.kind === "failed" ? " aa-kb-chip-bad" : ""}`}
          title={each.note}
          onClick={() => onPick(each.event)}
        >
          {each.label}
        </button>
      ))}
    </fieldset>
  );
}

interface Composing {
  event: string;
  qualifier: string;
  dryRun: boolean;
}

function RunSide(props: {
  setup: InvokeSetup;
  asked: Composing;
  onChange: (asked: Composing) => void;
  canSend: boolean;
  isRunning: boolean;
  isStopped: boolean;
  isBlocked: boolean;
  onSend: () => void;
}) {
  const { setup, asked } = props;
  const cantSend = !props.canSend || props.isRunning;
  return (
    <div class={RUN_SIDE}>
      <label class="tw:flex tw:flex-col tw:gap-1">
        <span class="tw:text-muted tw:text-[.78rem]">Run</span>
        <select
          class={PICK}
          value={asked.qualifier}
          onChange={(event) => props.onChange({ ...asked, qualifier: event.currentTarget.value })}
        >
          {setup.qualifiers.map((each) => (
            <option key={each.name} value={each.name}>
              {each.kind === "alias" ? `${each.name} → version ${each.version}` : each.name}
            </option>
          ))}
        </select>
      </label>
      <label class="aa-iv-dry tw:flex tw:items-center tw:gap-2">
        <input
          type="checkbox"
          checked={asked.dryRun}
          onChange={(event) => props.onChange({ ...asked, dryRun: event.currentTarget.checked })}
        />
        Only check I'm allowed (dry run)
      </label>
      {asked.dryRun ? (
        <p class={`${WARNING} tw:bg-paper!`}>
          <Icon of={ShieldCheck} size={14} />
          Lambda checks your permission and runs nothing.
        </p>
      ) : (
        <p class={WARNING}>
          <Icon of={CircleAlert} size={14} />
          This runs it for real: whatever it writes, sends or calls happens, and the run is billed.
        </p>
      )}
      <button type="button" class={GO} disabled={cantSend || props.isStopped} onClick={props.onSend}>
        {props.isRunning ? <span class={SPIN} aria-hidden="true" /> : <Icon of={Play} size={14} />}
        {props.isRunning ? "Running…" : asked.dryRun ? "Check" : "Invoke"}
      </button>
      {props.isBlocked && !cantSend ? <TryAnyway onClick={props.onSend} /> : null}
      <p class="tw:m-0 tw:text-muted tw:text-[.76rem]">
        {`Times out after ${setup.timeout_s} s · ${whole(setup.memory_mb)} MB · ${setup.runtime || "container"} · ${setup.architecture}`}
      </p>
    </div>
  );
}

/** The event from a file the user picked or dropped: its text, or why it can't be, and which file it came from. */
function useEventFile(most: number, onEvent: (event: string) => void) {
  const [problem, setProblem] = useState("");
  const [fileName, setFileName] = useState("");
  const load = async (file: File | undefined) => {
    if (!file) return;
    const refused = eventFileProblem(file.name, file.size, most);
    setProblem(refused);
    setFileName(refused ? "" : file.name);
    if (refused) return;
    try {
      onEvent(eventFileText(await file.text()));
    } catch (failure) {
      const said = failure instanceof Error ? failure.message : String(failure);
      setProblem(`Couldn't read ${file.name}: ${said}`);
      setFileName("");
    }
  };
  const forget = () => {
    setProblem("");
    setFileName("");
  };
  return { problem, fileName, load, forget };
}

/** The button that picks a .json file, its input hidden behind it. */
function UploadButton({ onFile }: { onFile: (file: File | undefined) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={input}
        type="file"
        accept=".json,application/json,.txt,text/plain"
        class={SR}
        tabIndex={-1}
        aria-hidden="true"
        onChange={(event) => {
          onFile(event.currentTarget.files?.[0]);
          event.currentTarget.value = "";
        }}
      />
      <button
        type="button"
        class={`${GHOST} aa-iv-upload tw:ml-auto`}
        title="Send a JSON file as the event (or drop one on the editor)"
        onClick={() => input.current?.click()}
      >
        <Icon of={Upload} size={13} />
        Upload .json
      </button>
    </>
  );
}

function Composer(props: {
  setup: InvokeSetup;
  asked: Composing;
  onChange: (asked: Composing) => void;
  isRunning: boolean;
  checking: JobChecking;
  onSend: () => void;
}) {
  const { setup, asked, onChange, checking } = props;
  const isBlocked = !asked.dryRun && checking.isBlocked;
  const isStopped = isBlocked || (!asked.dryRun && checking.isChecking);
  const check = checkEvent(asked.event, setup.max_event_bytes);
  const file = useEventFile(setup.max_event_bytes, (event) => onChange({ ...asked, event }));
  const edit = (event: string) => {
    file.forget();
    onChange({ ...asked, event });
  };
  return (
    <section class={`${COMPOSER} ${OV_ENTER}`} aria-label="The call">
      <div class="tw:min-w-0">
        <div class={OV_PANEL_HEAD}>
          <h2>Event</h2>
          <span>start from one, then edit it</span>
        </div>
        <EventChips setup={setup} onPick={edit} />
        <JsonEditor
          hook="aa-iv-editor"
          label="The event to send, as JSON"
          value={asked.event}
          isBad={!check.ok || Boolean(file.problem)}
          onChange={edit}
          onSubmit={() => {
            if (check.ok && !props.isRunning && !isStopped) props.onSend();
          }}
          onFile={file.load}
        />
        <p class={EDITOR_LINE}>
          {file.problem ? (
            <span class="tw:text-bad">{file.problem}</span>
          ) : check.ok ? (
            <span>
              {`JSON · ${byteWords(check.bytes)}${asked.event.trim() ? "" : " (sends {})"}`}
              {file.fileName ? ` · from ${file.fileName}` : ""}
            </span>
          ) : (
            <span class="tw:text-bad">{file.fileName ? `${file.fileName}: ${check.problem}` : check.problem}</span>
          )}
          <UploadButton onFile={file.load} />
          <button type="button" class={GHOST} onClick={() => onChange({ ...asked, event: formatEvent(asked.event) })}>
            Tidy
          </button>
          <span class="tw:text-[.74rem]">Ctrl Enter sends</span>
        </p>
      </div>
      <RunSide
        setup={setup}
        asked={asked}
        onChange={onChange}
        canSend={check.ok}
        isRunning={props.isRunning}
        isStopped={isStopped}
        isBlocked={isBlocked}
        onSend={props.onSend}
      />
    </section>
  );
}

/** While the call runs: how long it's been, and the runs that began since it was sent, their lines as they arrive. */
function Running({ state, timeout }: { state: CallState; timeout: number }) {
  const elapsed = useElapsed(state.phase === "running", state.startedAt);
  const newest = state.runs[0];
  const share = Math.min(1, elapsed / (timeout * MS_PER_SECOND));
  return (
    <section class={`${LIVE} ${OV_ENTER}`} aria-label="Running" aria-live="polite">
      <div class={OV_PANEL_HEAD}>
        <h2>
          <span class={`${SPIN} tw:mr-2 tw:align-[-2px]`} aria-hidden="true" />
          {`Running ${state.sent?.qualifier ?? ""}`}
        </h2>
        <span>{`${(elapsed / MS_PER_SECOND).toFixed(1)} s of its ${timeout} s timeout`}</span>
      </div>
      <div class={METER}>
        <span class={METER_FILL} style={{ width: `${share * PERCENT}%`, animation: "none" }} />
      </div>
      {newest ? (
        <RunLog key={newest.key} run={newest} />
      ) : (
        <p class={QUIET}>
          Waiting for its log: CloudWatch shows a run's lines a few seconds after they're written, and the whole run
          comes with the answer.
        </p>
      )}
    </section>
  );
}

function Strip({ page }: { page: InvokePage }) {
  const timeShare = shareOf(page.duration_ms, page.timeout_s * MS_PER_SECOND);
  const memoryShare = shareOf(page.max_memory_mb, page.memory_mb);
  const timeTone = timeShare !== null && timeShare >= TIGHT ? "warn" : "";
  const memoryTone = memoryShare !== null && memoryShare >= TIGHT ? "warn" : "";
  const ms = (value: number) => runTime(value);
  return (
    <dl class={`${STRIP} ${OV_ENTER}`} style={{ "--aa-step": 1 }}>
      <Stat label="Outcome" tone={page.ok ? "" : "bad"}>
        <dd>{page.ok ? (page.status_code ? String(page.status_code) : "OK") : page.function_error || "Failed"}</dd>
      </Stat>
      <Stat label="Run time" tone={timeTone}>
        <dd>
          {page.duration_ms === null ? "—" : <Counted value={page.duration_ms} format={ms} />}
          {page.billed_ms !== null ? <small>{`billed ${runTime(page.billed_ms)}`}</small> : null}
        </dd>
        {timeShare !== null ? (
          <div class={`${METER}${timeTone ? ` aa-tone-${timeTone}` : ""}`}>
            <span class={METER_FILL} style={{ width: `${Math.max(1, timeShare * PERCENT)}%` }} />
          </div>
        ) : null}
      </Stat>
      <Stat label="Start-up">
        <dd>
          {page.init_ms === null ? "warm" : <Counted value={page.init_ms} format={ms} />}
          {page.init_ms !== null ? <small>cold</small> : null}
        </dd>
      </Stat>
      <Stat label="Memory" tone={memoryTone}>
        <dd>
          {page.max_memory_mb === null ? "—" : <Counted value={page.max_memory_mb} format={whole} />}
          <small>{`of ${whole(page.memory_mb)} MB`}</small>
        </dd>
        {memoryShare !== null ? (
          <div class={`${METER}${memoryTone ? ` aa-tone-${memoryTone}` : ""}`}>
            <span class={METER_FILL} style={{ width: `${memoryShare * PERCENT}%` }} />
          </div>
        ) : null}
      </Stat>
      <Stat label="Cost">
        <dd>{page.cost === null ? "—" : page.cost < 0.01 ? `$${page.cost.toFixed(7)}` : dollars(page.cost)}</dd>
      </Stat>
    </dl>
  );
}

/** Where the round trip went, as one bar of its parts: the way there and back, the start-up, the handler. */
function TimeSplit({ page }: { page: InvokePage }) {
  const parts = timeSplit(page);
  if (!parts.length || page.round_trip_s === null) return null;
  const total = parts.reduce((sum, part) => sum + part.ms, 0) || 1;
  const tone = page.ok ? "" : " aa-tone-bad";
  return (
    <section class={`${OV_PANEL} aa-iv-time${tone} ${OV_ENTER}`} style={{ "--aa-step": 2 }}>
      <div class={OV_PANEL_HEAD}>
        <h2>{`Where the ${page.round_trip_s.toFixed(2)} s went`}</h2>
        <span>from sending it to its answer</span>
      </div>
      <div class={SPLIT} role="img" aria-label={parts.map((part) => `${part.label} ${runTime(part.ms)}`).join(", ")}>
        {parts.map((part, index) => (
          <span
            key={part.key}
            class={`${SPLIT_PART} aa-iv-${part.key}`}
            style={{ width: `${(part.ms / total) * PERCENT}%`, animationDelay: `${index * 0.15}s` }}
          />
        ))}
      </div>
      <ul class={SPLIT_KEYS}>
        {parts.map((part) => (
          <li key={part.key}>
            <span
              class={`${SPLIT_PART} aa-iv-${part.key} tw:inline-block tw:w-2.5! tw:h-2.5! tw:rounded-xs tw:mr-1.5`}
            />
            {`${part.label} `}
            <strong>{runTime(part.ms)}</strong>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Logged({ page }: { page: InvokePage }) {
  const from = page.logs_from === "tail" ? "the 4 KB tail that came with the answer" : "CloudWatch Logs";
  return (
    <section class={`${OV_PANEL} aa-iv-log ${OV_ENTER}`} style={{ "--aa-step": 3 }}>
      <div class={OV_PANEL_HEAD}>
        <h2>What it logged</h2>
        <span>{page.whole_log ? `from ${from}` : `from ${from}: cut short`}</span>
      </div>
      {page.run ? <RunLog run={page.run} /> : <p class={QUIET}>Its lines couldn't be read.</p>}
    </section>
  );
}

function Answer({ page }: { page: InvokePage }) {
  const text = typeof page.answer === "string" ? page.answer : "";
  return (
    <section class={`${OV_PANEL} aa-iv-answer`}>
      <div class={OV_PANEL_HEAD}>
        <h2>{page.ok ? "What it returned" : "What it said"}</h2>
        <span>{byteWords(page.answer_bytes)}</span>
      </div>
      {page.answer_is_json && page.answer !== null ? (
        <JsonTree value={page.answer} />
      ) : (
        <pre class={COMMAND}>{text ? text.slice(0, ANSWER_SHOWN_MOST) : "Nothing."}</pre>
      )}
    </section>
  );
}

function CallFacts({ page }: { page: InvokePage }) {
  return (
    <section class={`${OV_PANEL} aa-iv-call`}>
      <div class={OV_PANEL_HEAD}>
        <h2>This call</h2>
      </div>
      <dl class={FACTS}>
        <dt>Ran</dt>
        <dd>{page.version === page.qualifier ? page.version : `${page.qualifier} → ${page.version}`}</dd>
        {page.request_id ? (
          <>
            <dt>Request</dt>
            <dd title={page.request_id}>{page.request_id}</dd>
          </>
        ) : null}
        <dt>Event</dt>
        <dd>{byteWords(page.event_bytes)}</dd>
        {page.trace ? (
          <>
            <dt>Trace</dt>
            <dd>{Object.values(page.trace)[0]}</dd>
          </>
        ) : null}
      </dl>
      <pre class={COMMAND}>
        <CodeText text={page.command} />
      </pre>
      <CopyButton text={page.command} label="Copy the command" />
    </section>
  );
}

function Calls({ calls, onPick }: { calls: MadeCall[]; onPick: (call: MadeCall) => void }) {
  if (!calls.length) return null;
  return (
    <section class={`${OV_PANEL} aa-iv-history`}>
      <div class={OV_PANEL_HEAD}>
        <h2>Your calls</h2>
        <span>this session</span>
      </div>
      <ul class={CALLS}>
        {calls.map((call) => (
          <li key={`${call.at}|${call.request_id}`}>
            <button type="button" title="Use this event again" onClick={() => onPick(call)}>
              <span class={`${DOT} aa-tone-${call.tone}`} aria-hidden="true" />
              <span class="tw:truncate">{call.headline}</span>
              <span class="tw:text-muted tw:text-[.74rem]">{new Date(call.at).toLocaleTimeString()}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function verdictLinks(name: string, page: InvokePage): VerdictLink[] {
  if (page.dry_run || !page.request_id) return [];
  const logs = functionPage(name, LOGS_TAB, { request: page.request_id });
  const links: VerdictLink[] = [
    { label: `Run ${shortRequest(page.request_id)} in Logs`, href: logs, isPrimary: !page.ok },
  ];
  if (!page.ok) links.push({ label: "Its errors", href: functionPage(name, ERRORS_TAB), isPrimary: false });
  return links;
}

function Result(props: {
  name: string;
  page: InvokePage;
  offered: Set<string>;
  calls: MadeCall[];
  onPick: (call: MadeCall) => void;
}) {
  const { name, page } = props;
  return (
    <>
      <VerdictPanel
        key={page.request_id || page.verdict.headline}
        verdict={page.verdict}
        findings={page.findings}
        links={verdictLinks(name, page)}
        mood={page.ok ? "cheering" : "flopped"}
      />
      {page.dry_run ? null : (
        <>
          <Strip page={page} />
          <TimeSplit page={page} />
        </>
      )}
      <div class="aa-iv-columns tw:grid tw:grid-cols-[minmax(0,1fr)_340px] tw:gap-5 tw:items-start">
        <div class="tw:flex tw:flex-col tw:gap-4.5 tw:min-w-0">
          {page.dry_run ? null : <Logged page={page} />}
          <SharedFixes
            findings={page.findings}
            passing={page.passing}
            empty="Nothing to fix in this call."
            pageFor={(action) => pageForAction(name, action)}
            labelFor={(action) => actionLabel(name, action)}
            offered={props.offered}
          />
        </div>
        <aside class={SIDE} style={{ "--aa-step": 4 }}>
          {page.dry_run ? null : <Answer page={page} />}
          <CallFacts page={page} />
          <Calls calls={props.calls} onPick={props.onPick} />
        </aside>
      </div>
    </>
  );
}

function Notes({ notes }: { notes: InvokeNote[] }) {
  return (
    <>
      {notes.map((note) => (
        <p key={note.text} class={`${B_NOTE}${note.level === "warn" ? " aa-b-warn" : ""}`}>
          {note.text}
        </p>
      ))}
    </>
  );
}

function Invoker(props: { service: Service; name: string; setup: InvokeSetup; from: StepEvent | null }) {
  const { service, name, setup, from } = props;
  const firstQualifier = setup.qualifiers[0]?.name ?? "$LATEST";
  const [asked, setAsked] = useState<Composing>(() => ({
    event: from?.event ?? firstEvent(keptEvent(name, storage()), setup.events),
    qualifier: openingQualifier(setup, from),
    dryRun: false,
  }));
  const [calls, setCalls] = useState<MadeCall[]>(callsMade.get(name) ?? []);
  const sentEvent = useRef("");
  const { state, call } = useCall(name, (page) => {
    const made = withCall(callsMade.get(name) ?? [], madeCall(page, sentEvent.current));
    callsMade.set(name, made);
    setCalls(made);
  });

  const qualifier = asked.qualifier === firstQualifier ? "" : asked.qualifier;
  const checking = useJobCheck(invokeAccessAddress(name, qualifier));
  const change = (next: Composing) => {
    setAsked(next);
    keepEvent(name, next.event, storage());
  };
  const send = () => {
    sentEvent.current = asked.event;
    call(asked.event, qualifier, asked.dryRun);
  };
  const offered = new Set(service.commands.map((command) => command.name));
  const actions = {
    offered,
    run: (action: Action) => {
      const route = overviewActionRoute(name, action, service.commands);
      if (route) location.hash = route;
    },
  };
  const isRunning = state.phase === "running";
  return (
    <ActionsContext.Provider value={actions}>
      {from ? (
        <Origin
          from={from}
          notes={[from.note, qualifierNote(setup, from)]}
          wasEdited={!isSameEvent(asked.event, from.event)}
          onReset={() => change({ ...asked, event: from.event })}
        />
      ) : null}
      <Composer setup={setup} asked={asked} onChange={change} isRunning={isRunning} checking={checking} onSend={send} />
      {asked.dryRun || isRunning || (state.page && !checking.isBlocked) ? null : (
        <JobCheck checking={checking} verb="Call" />
      )}
      <Notes notes={state.notes} />
      {isRunning && !state.page ? <Running state={state} timeout={setup.timeout_s} /> : null}
      {from && state.page && !state.page.dry_run ? (
        <ThenNow from={from} page={state.page} wasEdited={!isSameEvent(sentEvent.current, from.event)} />
      ) : null}
      {state.page ? (
        <Result
          name={name}
          page={state.page}
          offered={offered}
          calls={calls}
          onPick={(made) => change({ ...asked, event: made.event })}
        />
      ) : null}
      {state.phase === "idle" && calls.length ? (
        <div class="tw:max-w-[340px]">
          <Calls calls={calls} onPick={(made) => change({ ...asked, event: made.event })} />
        </div>
      ) : null}
    </ActionsContext.Provider>
  );
}

/** The Invoke tab of `name`'s page, with the event a step of an execution sent when `args` names one. */
export function InvokeTab({ service, name, args }: { service: Service; name: string; args: Record<string, string> }) {
  const read = useRead<InvokeSetup>(setupAddress(name));
  const sent = useRead<StepEvent>(stepEventAddress(args));
  const isReady = read.data && !sent.reading;
  return (
    <div class={`${OV} aa-iv`}>
      {read.error ? <Trouble>{`Couldn't read what it runs: ${read.error}`}</Trouble> : null}
      {sent.error ? (
        <p class={`${B_NOTE} aa-b-warn aa-iv-no-event`}>{`The step's event isn't filled in: ${sent.error}`}</p>
      ) : null}
      {!isReady && (read.reading || sent.reading) ? (
        <Waiting service="lambda_functions">Reading its versions, aliases and recent runs…</Waiting>
      ) : null}
      {read.data && isReady ? (
        <>
          {Object.entries(read.data.errors).map(([part, code]) => (
            <p key={part} class={`${B_NOTE} aa-b-warn`}>{`Couldn't read its ${part} (${code}).`}</p>
          ))}
          <Invoker service={service} name={name} setup={read.data} from={sent.data} />
        </>
      ) : null}
      {read.data ? null : (
        <button type="button" class={`${GHOST} tw:w-fit`} onClick={read.readAgain} hidden={!read.error}>
          <Icon of={RotateCcw} />
          Read again
        </button>
      )}
    </div>
  );
}
