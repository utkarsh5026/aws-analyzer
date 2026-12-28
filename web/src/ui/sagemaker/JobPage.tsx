/**
 * A training job's own page (`#/sagemaker_env/@training_job/<name>`, GET /api/sagemaker_env/job?name=): what happened
 * in a sentence, what it went through and which parts were billed, where the script broke, each instance's log with
 * the error's lines tinted, what to change, and how the job was set up.
 */

import { useState } from "preact/hooks";
import type { BrokeAt, HostStory, JobPage } from "../../api/sagemaker";
import type { Service } from "../../api/types";
import { agentAbout } from "../../lib/agentCommands";
import { browseRoute } from "../../lib/folder";
import { asksOf } from "../../lib/nimAnswers";
import type { Route } from "../../lib/route";
import {
  errorPieces,
  logTime,
  phaseShares,
  sagemakerAddress,
  sagemakerPage,
  sagemakerTabOf,
  spanLabel,
  TRAINING_TAB,
} from "../../lib/sagemakerPage";
import { SAGEMAKER, spanWords } from "../../lib/thisMachine";
import { Command } from "../apigateway/TabParts";
import { Pill } from "../athena/parts";
import { OV, QUIET, SEG } from "../look";
import { Nothing, Trouble } from "../nim/Said";
import { KeepMePosted } from "../notifications/KeepMePosted";
import { VerdictPanel } from "../overview/Parts";
import { Waiting } from "../scenes/Scene";
import { readAfresh, useRead } from "../useRead";
import { ReadControls, SageMakerHead } from "./Head";
import { Facts, NAME, Notes, Panel, STACK, TWO } from "./parts";

const PHASE = "tw:grid tw:place-items-center tw:min-w-0 tw:px-2 tw:text-center tw:overflow-hidden";
const BILLED_LOOKS = [
  "tw:bg-accent-soft tw:text-accent-deep",
  "tw:bg-[color-mix(in_srgb,var(--accent)_38%,var(--surface))] tw:text-ink",
  "tw:bg-[color-mix(in_srgb,var(--accent)_24%,var(--surface))] tw:text-ink",
];
const ENDINGS: Record<string, string> = {
  bad: "tw:bg-bad tw:text-surface",
  ok: "tw:bg-ok tw:text-surface",
  warn: "tw:bg-warn-soft tw:text-warn",
};
const ERROR = [
  "aa-sm-error tw:m-0 tw:py-3 tw:px-3.5 tw:rounded-lg tw:bg-bad-soft tw:font-mono tw:text-[.78rem] tw:leading-[1.6]",
  "tw:whitespace-pre-wrap tw:[overflow-wrap:anywhere] tw:text-ink tw:[&_mark]:bg-warn-ring tw:[&_mark]:text-ink",
  "tw:[&_mark]:rounded-[3px] tw:[&_mark]:px-0.5",
].join(" ");
const LOG = [
  "aa-sm-log tw:max-h-[420px] tw:overflow-auto tw:rounded-lg tw:border tw:border-line tw:bg-paper tw:py-1.5",
  "tw:font-mono tw:text-[.76rem] tw:leading-[1.65]",
].join(" ");
const LOG_ROW = [
  "tw:grid tw:grid-cols-[64px_minmax(0,1fr)] tw:gap-3 tw:px-3 tw:whitespace-pre-wrap tw:[overflow-wrap:anywhere]",
  "tw:[&_time]:text-muted tw:[&.aa-error]:bg-bad-soft",
].join(" ");

function Phases({ page }: { page: JobPage }) {
  const { job, phases } = page;
  if (!phases.length) return null;
  const shares = phaseShares(phases);
  const ending = ENDINGS[job.tone];
  let billed = 0;
  return (
    <Panel
      title="What it went through"
      note={[spanLabel(job.created, job.ended), "starting isn't billed"].filter(Boolean).join(" · ")}
      step={1}
    >
      <div class="aa-sm-phases tw:flex tw:h-9.5 tw:gap-0.5 tw:rounded-lg tw:overflow-hidden tw:text-[.8rem] tw:font-medium">
        {phases.map((phase, index) => {
          const look = phase.is_billed ? BILLED_LOOKS[billed++ % BILLED_LOOKS.length] : "tw:bg-paper-2 tw:text-muted";
          return (
            <div key={phase.name} class={`${PHASE} ${look}`} style={{ flex: shares[index] }}>
              {`${phase.name} · ${spanWords(phase.seconds)}`}
            </div>
          );
        })}
        {ending ? <div class={`${PHASE} tw:flex-none ${ending}`}>{job.status}</div> : null}
      </div>
    </Panel>
  );
}

function Broke({ broke }: { broke: BrokeAt }) {
  return (
    <Panel title="Where it broke" note={`in ${broke.host}'s log`}>
      <pre class={ERROR}>
        {broke.lines.map((line, index) => (
          <span key={index} class="tw:block">
            {errorPieces(line, broke.file, broke.line).map((piece, at) =>
              piece.isMarked ? <mark key={at}>{piece.text}</mark> : piece.text,
            )}
          </span>
        ))}
      </pre>
    </Panel>
  );
}

function HostPick({ hosts, at, onPick }: { hosts: HostStory[]; at: number; onPick: (at: number) => void }) {
  if (hosts.length === 1) return <>{hosts[0]?.host}</>;
  return (
    <fieldset class={SEG} aria-label="Which instance's log">
      {hosts.map((host, index) => (
        <button key={host.host} type="button" class={index === at ? "aa-on" : ""} onClick={() => onPick(index)}>
          {host.has_error ? `${host.host} · failed` : host.host}
        </button>
      ))}
    </fieldset>
  );
}

function Log({ hosts, neverStarted }: { hosts: HostStory[]; neverStarted: boolean }) {
  const [at, setAt] = useState(
    Math.max(
      0,
      hosts.findIndex((host) => host.has_error),
    ),
  );
  const shown = hosts[at];
  if (!shown) {
    const why = neverStarted ? "It never started, so it has no log." : "It has written no log in CloudWatch yet.";
    return (
      <Panel title="Its log" step={3}>
        <Nothing>{why}</Nothing>
      </Panel>
    );
  }
  return (
    <Panel title="Its log" note={<HostPick hosts={hosts} at={at} onPick={setAt} />} step={3}>
      <section class={LOG} aria-label={`${shown.host}'s log`}>
        {shown.rows.map((row, index) => (
          <div key={index} class={`${LOG_ROW}${row.is_error ? " aa-error" : ""}`}>
            <time dateTime={row.when ?? ""}>{logTime(row.when)}</time>
            <span>{row.text}</span>
          </div>
        ))}
      </section>
      <p class={`${QUIET} tw:mt-2! tw:mb-0!`}>
        {shown.cut_short ? `The last ${shown.rows.length} lines, times in UTC.` : "Times in UTC."}
      </p>
    </Panel>
  );
}

function Steps({ page }: { page: JobPage }) {
  if (!page.steps.length) return null;
  return (
    <Panel title="What to change" note={page.steps_note}>
      <ol class="tw:m-0 tw:pl-4.5 tw:text-[.88rem] tw:leading-[1.7]">
        {page.steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
    </Panel>
  );
}

function placeRow([label, path]: [string, string]): [string, preact.ComponentChildren] {
  if (!path.startsWith("s3://")) return [label, path];
  return [
    label,
    <a key={path} class="tw:font-mono tw:text-[.78rem]" href={browseRoute({ uri: path })}>
      {path}
    </a>,
  ];
}

function Setup({ page }: { page: JobPage }) {
  const inputs = page.inputs.map(([channel, path]): [string, string] => [`Input: ${channel}`, path]);
  return (
    <>
      <Panel title="How it was set up" step={3}>
        <Facts rows={[...page.facts, ...[...inputs, ...page.outputs].map(placeRow)]} />
      </Panel>
      {page.hyperparameters.length ? (
        <Panel title="Hyperparameters" note={String(page.hyperparameters.length)} step={4}>
          <Facts rows={page.hyperparameters} wide />
        </Panel>
      ) : null}
    </>
  );
}

function Results({ page }: { page: JobPage }) {
  const { metrics } = page.job;
  if (!metrics.length) return null;
  return (
    <Panel title="Its last metrics">
      <Facts rows={metrics.map(([name, value]) => [name, String(Number(value.toPrecision(5)))])} wide />
    </Panel>
  );
}

function Body({ page }: { page: JobPage }) {
  const isBad = page.job.tone === "bad";
  const ask = agentAbout("training-failed", SAGEMAKER, page.name);
  return (
    <>
      <VerdictPanel
        verdict={page.verdict}
        asks={asksOf(page.answers)}
        links={isBad ? [{ label: "Ask the agent", href: ask, isPrimary: true }] : []}
      />
      <Notes notes={page.notes} />
      <Phases page={page} />
      <div class={TWO}>
        <div class={STACK}>
          {page.broke ? <Broke broke={page.broke} /> : null}
          {!page.broke && page.failure ? (
            <Panel title="What SageMaker says">
              <Command text={page.failure} />
            </Panel>
          ) : null}
          <Log hosts={page.hosts} neverStarted={page.job.never_started} />
        </div>
        <div class={STACK}>
          <Steps page={page} />
          <Results page={page} />
          <Setup page={page} />
        </div>
      </div>
    </>
  );
}

/** The page of the training job `route` names. */
export function TrainingJobPage({ service, route }: { service: Service; route: Route }) {
  const [readings, setReadings] = useState(0);
  const again: Record<string, string> = readings ? { refresh: "true", n: String(readings) } : {};
  const read = useRead<JobPage>(sagemakerAddress("job", { name: route.name, ...again }));
  const page = read.data;
  return (
    <>
      <SageMakerHead
        service={service}
        tab={sagemakerTabOf(TRAINING_TAB)}
        thing={route.name}
        line={
          <span class="tw:inline-flex tw:items-center tw:gap-2.5">
            <span class={`${NAME} tw:text-ink`}>{route.name}</span>
            {page ? <Pill label={page.job.status} tone={page.job.tone} /> : null}
            <a href={sagemakerPage(TRAINING_TAB)}>All training jobs</a>
          </span>
        }
        controls={
          <ReadControls readAt={page?.read_at ?? ""} reading={read.reading} onRead={() => setReadings(readings + 1)}>
            {page?.job.tone === "live" ? (
              <KeepMePosted
                thing={{ kind: "training_job", parts: [route.name] }}
                isOpened
                onEnded={() => readAfresh("api/sagemaker_env/")}
              />
            ) : null}
          </ReadControls>
        }
      />
      <div class={`${OV} aa-sm`}>
        {read.error ? <Trouble>{`Couldn't read ${route.name}: ${read.error}`}</Trouble> : null}
        {!page && read.reading ? <Waiting service="sagemaker_env">Reading the job and its log…</Waiting> : null}
        {page ? <Body key={page.read_at} page={page} /> : null}
      </div>
    </>
  );
}
