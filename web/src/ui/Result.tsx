/**
 * The line above a report (running with its progress and a Stop button, stopped, failed, or which call it was) and
 * the report, drawn from its blocks (blocks/): a call in it that names a command the page offers runs with a click,
 * and any other copies. While a job runs, the reports it has shown so far are drawn as they come.
 */

import { RotateCw, Square } from "lucide-preact";
import { useEffect, useState } from "preact/hooks";
import type { Progress, Report, Service } from "../api/types";
import { ActionsContext } from "../blocks/actions";
import { ReportView } from "../blocks/Report";
import type { Action } from "../blocks/types";
import { duration, progressShare, progressText } from "../lib/progress";
import { Icon } from "./Icon";
import { GHOST, SPIN, STATUS } from "./look";
import type { Shown, Status } from "./useRuns";

const PROGRESS_TRACK = [
  "aa-progress-track tw:relative tw:[flex:0_1_280px] tw:h-1.5 tw:overflow-hidden tw:rounded-[99px]",
  "tw:bg-paper-2 tw:[&_span]:absolute tw:[&_span]:inset-[0_auto_0_0] tw:[&_span]:rounded-[99px]",
  "tw:[&_span]:bg-accent tw:[&_span]:[transition:width_.25s_ease] tw:[&.aa-unknown_span]:w-[30%]",
  "tw:[&.aa-unknown_span]:[animation:aa-slide_1.4s_ease-in-out_infinite]",
  "tw:motion-reduce:[&_span]:[transition:none] tw:motion-reduce:[&.aa-unknown_span]:[animation:none]",
  "tw:motion-reduce:[&.aa-unknown_span]:w-full tw:motion-reduce:[&.aa-unknown_span]:opacity-35",
].join(" ");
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
        class={`${PROGRESS_TRACK}${share === null ? " aa-unknown" : ""}`}
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={share === null ? undefined : Math.round(share * 100)}
      >
        <span style={share === null ? undefined : { width: `${share * 100}%` }} />
      </div>
      <span class="aa-progress-text tw:text-muted tw:text-[.82rem]">{label}</span>
    </div>
  );
}

function RunningLine({ status, onStop }: { status: Running; onStop: () => void }) {
  return (
    <div class={`${STATUS} aa-running`} role="status">
      <div class="aa-status-row tw:flex tw:flex-wrap tw:items-center tw:gap-2.5">
        <span class={SPIN} aria-hidden="true" />
        {"Running "}
        <code>{status.call}</code> <Seconds started={status.started} />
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
    </div>
  );
}

interface LineProps {
  status: Status;
  onAgain: () => void;
  onStop: () => void;
}

function StatusLine({ status, onAgain, onStop }: LineProps) {
  if (status.kind === "running") return <RunningLine status={status} onStop={onStop} />;
  if (status.kind === "failed") {
    return <div class={`${STATUS} aa-bad`}>{`Couldn't run ${status.call}: ${status.message}`}</div>;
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
  const actions = { offered: new Set(service.commands.map((command) => command.name)), run: onAction };
  return (
    <div class={`${REPORT}${waiting ? " aa-waiting" : ""}`}>
      <ActionsContext.Provider value={actions}>
        {report.reports.map((shown, index) => (
          <ReportView key={index} report={shown} service={report.service} />
        ))}
      </ActionsContext.Provider>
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
      {shown.status ? <StatusLine status={shown.status} onAgain={onAgain} onStop={onStop} /> : null}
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
