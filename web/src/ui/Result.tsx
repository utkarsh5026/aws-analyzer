/**
 * The line above a report (running with its progress and a Stop button, stopped, failed, or which call it was) and
 * the report, drawn from its blocks (blocks/): a call in it that names a command the page offers runs with a click,
 * and any other copies. While a job runs, the reports it has shown so far are drawn as they come; the running line is
 * a card whose border a light runs round, its call typed out once as the run starts.
 */

import { RotateCw, Square } from "lucide-preact";
import { useEffect, useState } from "preact/hooks";
import type { Progress, Report, Service } from "../api/types";
import { ActionsContext } from "../blocks/actions";
import { ArrivingContext, useFirstShown } from "../blocks/arriving";
import { OverviewContext } from "../blocks/Findings";
import { isOverviewCommand } from "../blocks/findingParts";
import { ReportView } from "../blocks/Report";
import type { Action } from "../blocks/types";
import { pageForCall } from "../lib/pages";
import { duration, progressShare, progressText } from "../lib/progress";
import { Icon } from "./Icon";
import { GHOST, SHEEN, SPIN, SR, STATUS, STROKES } from "./look";
import { Trouble } from "./nim/Said";
import { Scene } from "./scenes/Scene";
import { useTyped } from "./typing";
import type { Shown, Status } from "./useRuns";

const PROGRESS_TRACK = [
  "aa-progress-track tw:relative tw:[flex:0_1_280px] tw:h-1.5 tw:overflow-hidden tw:rounded-[99px]",
  "tw:bg-paper-2 tw:[&_span]:absolute tw:[&_span]:inset-[0_auto_0_0] tw:[&_span]:rounded-[99px]",
  "tw:[&_span]:bg-accent tw:[&_span]:overflow-hidden tw:[&_span]:[transition:width_.6s_cubic-bezier(.2,.8,.2,1)]",
  "tw:[&_span::after]:[content:''] tw:[&_span::after]:absolute tw:[&_span::after]:inset-0",
  "tw:[&_span::after]:[background:linear-gradient(90deg,transparent,var(--glint),transparent)_0_0/60%_100%_no-repeat]",
  "tw:[&_span::after]:[animation:aa-sheen_1.5s_ease-in-out_infinite]",
  "tw:motion-reduce:[&_span]:[transition:none] tw:motion-reduce:[&_span::after]:hidden",
].join(" ");
const RUNNING_CARD = [
  "aa-running-card tw:py-3 tw:px-4 tw:rounded-[10px] tw:border-[1.5px] tw:border-transparent",
  "tw:[background:linear-gradient(var(--surface),var(--surface))_padding-box,conic-gradient(from_var(--aa-orbit),transparent_0_62%,color-mix(in_srgb,var(--accent)_40%,transparent)_80%,var(--accent)_92%,transparent_100%)_border-box,linear-gradient(var(--line),var(--line))_border-box]",
  "tw:[animation:aa-orbit_2.6s_linear_infinite] tw:motion-reduce:[animation:none]",
  "tw:motion-reduce:[background:var(--surface)] tw:motion-reduce:border-line",
].join(" ");
const CARET = [
  "aa-caret tw:inline-block tw:w-[7px] tw:h-[1.05em] tw:align-[-.15em] tw:ml-px tw:bg-accent",
  "tw:[animation:aa-caret_1s_steps(1)_infinite]",
].join(" ");
const COMING = "aa-coming tw:grid tw:flex-1 tw:gap-2.5 tw:[&_i]:block tw:[&_i]:h-2.5 tw:[&_i]:rounded-md";
const REPORT = [
  "aa-report tw:pt-1 tw:px-5.5 tw:pb-4.5 tw:border tw:border-line tw:border-l-3 tw:border-l-accent",
  "tw:rounded-[10px] tw:bg-surface tw:[box-shadow:var(--shadow)] tw:[overflow-x:clip]",
  "tw:[&.aa-waiting]:opacity-45 tw:[&_:is(button,code,pre)]:[font-family:inherit]",
  "tw:[&_:is(code,pre,.aa-call,.aa-b-path)]:font-mono",
  "tw:[&_:is(code,pre,.aa-call,.aa-b-path)]:text-[.86em]",
  "tw:[&_:is(code,pre,.aa-call,.aa-b-path)]:[font-feature-settings:'calt'_0,'liga'_0]",
  "tw:[&_:is(button,a,summary,[tabindex]):focus-visible]:[outline:2px_solid_var(--focus)]",
  "tw:[&_:is(button,a,summary,[tabindex]):focus-visible]:[outline-offset:2px]",
  "tw:[&_:is(button,a,summary,[tabindex]):focus-visible]:rounded-[5px] tw:[container-type:inline-size]",
  "tw:[.aa-s3-panel_&]:pt-0.5 tw:[.aa-s3-panel_&]:px-3.5 tw:[.aa-s3-panel_&]:pb-3",
].join(" ");

const TICK_MS = 1000;

function Seconds({ started }: { started: number }) {
  const [text, setText] = useState("");
  useEffect(() => {
    const timer = setInterval(() => setText(`${Math.round((Date.now() - started) / 1000)} s`), TICK_MS);
    return () => clearInterval(timer);
  }, [started]);
  return <span>{text}</span>;
}

type Running = Extract<Status, { kind: "running" }>;

function ProgressBar({ progress }: { progress: Progress }) {
  const share = progressShare(progress);
  const label = progressText(progress);
  return (
    <div class="aa-progress tw:flex tw:flex-wrap tw:items-center tw:gap-[4px_12px] tw:mt-2">
      <div
        class={share === null ? `${PROGRESS_TRACK} aa-unknown ${STROKES}` : PROGRESS_TRACK}
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={share === null ? undefined : Math.round(share * 100)}
      >
        {share === null ? null : <span style={{ width: `${share * 100}%` }} />}
      </div>
      <span class="aa-progress-text tw:text-muted tw:text-[.82rem]">{label}</span>
    </div>
  );
}

/** The call being run, typed out once as the run starts (read whole by a screen reader), then a turning ring. */
function RunningCall({ status }: { status: Running }) {
  const { shown, isTyped } = useTyped(status.call, `${status.started}:${status.call}`);
  return (
    <>
      <span class={isTyped ? SPIN : `${SPIN} tw:opacity-0`} aria-hidden="true" />
      {"Running "}
      <span class={SR}>{status.call}</span>
      <code aria-hidden="true">
        {shown}
        {isTyped ? null : <span class={CARET} />}
      </code>
    </>
  );
}

/** The service at work, and bars where the report will be, while the first one hasn't come. */
function Coming({ service }: { service: string }) {
  return (
    <div class="tw:flex tw:items-center tw:gap-6 tw:mt-3.5">
      <Scene service={service} isWorking />
      <div class={COMING} aria-hidden="true">
        <i class={`${SHEEN} tw:w-[38%] tw:h-3.5`} />
        <i class={`${SHEEN} tw:w-[82%]`} />
        <i class={`${SHEEN} tw:w-[64%]`} />
      </div>
    </div>
  );
}

function RunningLine({ status, service, hasReport, onStop }: Omit<LineProps, "onAgain"> & { status: Running }) {
  return (
    <div class={`${STATUS} aa-running ${RUNNING_CARD}`} role="status">
      <div class="aa-status-row tw:flex tw:flex-wrap tw:items-center tw:gap-2.5">
        <RunningCall status={status} /> <Seconds started={status.started} />
        <button
          class={`${GHOST} aa-stop tw:ml-auto tw:disabled:opacity-60 tw:disabled:cursor-default`}
          type="button"
          onClick={onStop}
          disabled={status.stopping}
        >
          {status.stopping ? (
            "Stopping…"
          ) : (
            <>
              <Icon of={Square} />
              Stop
            </>
          )}
        </button>
      </div>
      {status.progress ? <ProgressBar progress={status.progress} /> : null}
      {status.note ? <p class="aa-status-note tw:mt-1.5 tw:mx-0 tw:mb-0 tw:text-muted">{status.note}</p> : null}
      {hasReport ? null : <Coming service={service} />}
    </div>
  );
}

interface LineProps {
  /** The service's key in the catalog, whose scene plays while it's read. */
  service: string;
  status: Status;
  hasReport: boolean;
  onAgain: () => void;
  onStop: () => void;
}

function StatusLine({ status, service, hasReport, onAgain, onStop }: LineProps) {
  if (status.kind === "running")
    return <RunningLine status={status} service={service} hasReport={hasReport} onStop={onStop} />;
  if (status.kind === "failed") {
    return <Trouble>{`Couldn't run ${status.call}: ${status.message}`}</Trouble>;
  }
  const said = status.kind === "stopped" ? ` · stopped after ${duration(status.seconds)} · ` : ` · ${status.when} · `;
  return (
    <div class={STATUS}>
      <code>{status.call}</code>
      {said}
      <button class={GHOST} type="button" onClick={onAgain}>
        <Icon of={RotateCw} />
        Run again
      </button>
    </div>
  );
}

export interface ReportProps {
  report: Report;
  waiting: boolean;
  service: Service;
  onAction: (action: Action) => void;
}

export function ReportBox({ report, waiting, service, onAction }: ReportProps) {
  const actions = {
    offered: new Set(service.commands.map((command) => command.name)),
    run: onAction,
    pageFor: (action: Action) => pageForCall(service.key, action),
    titles: new Map(service.commands.map((command) => [command.name, command.title])),
  };
  const isArriving = useFirstShown(report);
  const isOverview = isOverviewCommand(report.command, service.overview);
  return (
    <div class={`${REPORT}${waiting ? " aa-waiting" : ""}${isArriving ? " aa-arriving" : ""}`}>
      <ArrivingContext.Provider value={isArriving}>
        <ActionsContext.Provider value={actions}>
          <OverviewContext.Provider value={isOverview}>
            {report.reports.map((shown, index) => (
              <ReportView key={index} report={shown} service={report.service} />
            ))}
          </OverviewContext.Provider>
        </ActionsContext.Provider>
      </ArrivingContext.Provider>
    </div>
  );
}

interface ResultProps {
  shown: Shown;
  service: Service;
  onAgain: () => void;
  onStop: () => void;
  onAction: (action: Action) => void;
}

export function Result({ shown, service, onAgain, onStop, onAction }: ResultProps) {
  return (
    <div class="aa-result tw:mt-4 tw:[.aa-pagehead_+_.aa-pagetabs_+_&]:mt-4.5">
      {shown.status ? (
        <StatusLine
          status={shown.status}
          service={service.key}
          hasReport={Boolean(shown.report)}
          onAgain={onAgain}
          onStop={onStop}
        />
      ) : null}
      {shown.report ? (
        <ReportBox
          key={shown.report.call}
          report={shown.report}
          waiting={shown.waiting}
          service={service}
          onAction={onAction}
        />
      ) : null}
    </div>
  );
}
