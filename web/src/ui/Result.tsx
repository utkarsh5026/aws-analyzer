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
import type { Shown, Status } from "./useRuns";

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
    <div class="aa-progress">
      <div
        class={`aa-progress-track${share === null ? " aa-unknown" : ""}`}
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={share === null ? undefined : Math.round(share * 100)}
      >
        <span style={share === null ? undefined : { width: `${share * 100}%` }} />
      </div>
      <span class="aa-progress-text">{label}</span>
    </div>
  );
}

function RunningLine({ status, onStop }: { status: Running; onStop: () => void }) {
  return (
    <div class="aa-status aa-running" role="status">
      <div class="aa-status-row">
        <span class="aa-spin" aria-hidden="true" />
        {"Running "}
        <code>{status.call}</code> <Seconds started={status.started} />
        <button class="aa-ghost aa-stop" type="button" onClick={onStop} disabled={status.stopping}>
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
      {status.note ? <p class="aa-status-note">{status.note}</p> : null}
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
    return <div class="aa-status aa-bad">{`Couldn't run ${status.call}: ${status.message}`}</div>;
  }
  const said = status.kind === "stopped" ? ` · stopped after ${duration(status.seconds)} · ` : ` · ${status.when} · `;
  return (
    <div class="aa-status">
      <code>{status.call}</code>
      {said}
      <button class="aa-ghost" type="button" onClick={onAgain}>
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
    <div class={`aa-report${waiting ? " aa-waiting" : ""}`}>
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
    <div class="aa-result">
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
