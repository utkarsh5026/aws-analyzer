/**
 * SageMaker's Training jobs tab: how many failed and why in a sentence, each job as a bar from when it started to when
 * it ended, and the jobs, failures first, beside the one picked: what went wrong, what to change, and its own page
 * (JobPage.tsx) with its log and settings.
 */

import type { JobLine, TrainingPage } from "../../api/sagemaker";
import { changedAgo } from "../../lib/ago";
import { keptWindow } from "../../lib/dayWindow";
import { asksOf } from "../../lib/nimAnswers";
import {
  dollars,
  jobBar,
  pickedJob,
  sagemakerPage,
  TRAINING_TAB,
  timelineStart,
  timeTicks,
  trainingJobPage,
} from "../../lib/sagemakerPage";
import { spanWords } from "../../lib/thisMachine";
import { Pill } from "../athena/parts";
import { Nothing } from "../nim/Said";
import { BUTTON, Counted, VerdictPanel, whole } from "../overview/Parts";
import { Boxed, Facts, Figure, NAME, Notes, Panel, ROW, SMALL, Strip } from "./parts";

const TICKS = 8;
const MOST_BARS = 14;
const LANE = "tw:grid tw:grid-cols-[190px_minmax(0,1fr)] tw:gap-3 tw:items-center tw:h-6.5";
const BAR_COLOURS: Record<string, string> = { bad: "tw:bg-bad", live: "tw:bg-accent", ok: "tw:bg-ok" };

function pick(name: string, args: Record<string, string>) {
  location.replace(sagemakerPage(TRAINING_TAB, { ...keptWindow(args), job: name }));
}

function tookWords(job: JobLine): string {
  if (job.never_started) return "never started";
  if (job.seconds === null) return "";
  return job.tone === "live" ? `${spanWords(job.seconds)} so far` : spanWords(job.seconds);
}

function costWords(job: JobLine): string {
  if (job.never_started) return "not billed";
  return job.cost === null ? "price not known" : dollars(job.cost);
}

function Timeline({ page, args }: { page: TrainingPage; args: Record<string, string> }) {
  const since = timelineStart(page);
  const ticks = timeTicks(since, page.until, TICKS);
  const shown = page.jobs.slice(0, MOST_BARS);
  const others = page.jobs.length - shown.length;
  return (
    <Panel
      title="When they ran"
      note={
        others ? `the first ${MOST_BARS}, failures first · ${whole(others)} more in the list` : "from start to end, UTC"
      }
    >
      <div class="tw:relative">
        <div class="tw:absolute tw:inset-y-0 tw:right-0 tw:left-[202px]" aria-hidden="true">
          {ticks.map((tick) => (
            <i key={tick.at} class="tw:absolute tw:inset-y-0 tw:w-px tw:bg-line" style={{ left: `${tick.at}%` }} />
          ))}
        </div>
        {shown.map((job) => {
          const bar = jobBar(job, since, page.until);
          return (
            <div key={job.name} class={LANE}>
              <span class="tw:font-mono tw:text-[.78rem] tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap">
                {job.name}
              </span>
              <span class="tw:relative tw:h-3.5">
                <button
                  type="button"
                  title={`${job.name}: ${job.status.toLowerCase()}, ${tookWords(job)}`}
                  aria-label={`Show ${job.name}`}
                  onClick={() => pick(job.name, args)}
                  class={`tw:absolute tw:inset-y-0 tw:min-w-[9px] tw:p-0 tw:border-0 tw:rounded tw:cursor-pointer ${BAR_COLOURS[job.tone] ?? "tw:bg-muted"}`}
                  style={{ left: `min(${bar.left}%, calc(100% - 9px))`, width: `${bar.width}%` }}
                />
              </span>
            </div>
          );
        })}
      </div>
      <div class="tw:relative tw:h-4.5 tw:mt-1.5 tw:ml-[202px] tw:text-[.74rem] tw:text-muted" aria-hidden="true">
        {ticks.map((tick, index) => (
          <span
            key={tick.at}
            class="tw:absolute tw:whitespace-nowrap"
            style={{ left: `${tick.at}%`, translate: index === 0 ? "0" : index === TICKS - 1 ? "-100%" : "-50%" }}
          >
            {tick.label}
          </span>
        ))}
      </div>
    </Panel>
  );
}

function JobRow({ job, isOn, onPick }: { job: JobLine; isOn: boolean; onPick: () => void }) {
  const words = [job.kind, changedAgo(job.created), tookWords(job), costWords(job)].filter(Boolean);
  return (
    <button
      type="button"
      class={`${ROW} tw:grid-cols-[minmax(0,1fr)_auto]${isOn ? " aa-on" : ""}`}
      aria-pressed={isOn}
      onClick={onPick}
    >
      <span class="tw:min-w-0">
        <b class={NAME}>{job.name}</b>
        <small class={SMALL}>{words.join(" · ")}</small>
      </span>
      <Pill label={job.status} tone={job.tone} />
    </button>
  );
}

function metricRows(job: JobLine): [string, string][] {
  return job.metrics.map(([name, value]) => [name, String(Number(value.toPrecision(5)))]);
}

function Detail({ job }: { job: JobLine }) {
  return (
    <Panel
      title={<span class={NAME}>{job.name}</span>}
      note={<Pill label={job.kind || job.status} tone={job.tone} />}
      step={4}
    >
      {job.reason ? (
        <Boxed tone="bad">
          <p class="tw:font-mono tw:text-[.8rem] tw:[overflow-wrap:anywhere]">{job.reason}</p>
          {job.advice ? <p>{`${job.advice}.`}</p> : null}
        </Boxed>
      ) : null}
      <Facts
        rows={[
          ["Ran", tookWords(job)],
          ["Ran on", job.instances],
          ["Cost", costWords(job)],
          ["Made", changedAgo(job.created)],
          ...metricRows(job),
        ]}
      />
      <a class={`${BUTTON} aa-primary tw:mt-3.5`} href={trainingJobPage(job.name)}>
        Open its log and settings
      </a>
    </Panel>
  );
}

function Numbers({ page }: { page: TrainingPage }) {
  const { totals } = page;
  const running = page.jobs.find((job) => job.tone === "live");
  const kinds = new Set(page.jobs.map((job) => job.kind).filter(Boolean)).size;
  const reasons = totals.failed ? `${kinds} ${kinds === 1 ? "reason" : "different reasons"}` : "none";
  return (
    <Strip>
      <Figure label="Training jobs" about={page.cut_short ? `the newest ${page.limit}` : "made in this window"}>
        <Counted value={totals.jobs} format={whole} />
      </Figure>
      <Figure label="Failed" tone={totals.failed ? "bad" : ""} about={reasons}>
        <Counted value={totals.failed} format={whole} />
      </Figure>
      <Figure label="Running now" about={running?.name ?? "none"}>
        <Counted value={totals.running} format={whole} />
      </Figure>
      <Figure label="Finished" about="without an error">
        <Counted value={totals.finished} format={whole} />
      </Figure>
      <Figure label="Cost" about={totals.unpriced ? `${totals.unpriced} without a known price` : "at list prices"}>
        <Counted value={totals.cost} format={dollars} />
      </Figure>
    </Strip>
  );
}

export function Training({ page, args }: { page: TrainingPage; args: Record<string, string> }) {
  const shown = pickedJob(page.jobs, args.job);
  const failure = page.jobs.find((job) => job.tone === "bad");
  const links = failure
    ? [{ label: "Open the latest failure", href: trainingJobPage(failure.name), isPrimary: true }]
    : [];
  return (
    <>
      <VerdictPanel verdict={page.verdict} asks={asksOf(page.answers)} links={links} />
      <Notes notes={page.notes} />
      {shown ? (
        <>
          <Numbers page={page} />
          <Timeline page={page} args={args} />
          <div class="tw:grid tw:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] tw:gap-4.5 tw:items-start">
            <Panel title="Every job" note="failures first" step={3}>
              <div class="tw:max-h-[640px] tw:overflow-auto">
                {page.jobs.map((job) => (
                  <JobRow key={job.name} job={job} isOn={job.name === shown.name} onPick={() => pick(job.name, args)} />
                ))}
              </div>
            </Panel>
            <Detail job={shown} />
          </div>
        </>
      ) : (
        <Nothing>No training jobs in this window. Try a longer one above.</Nothing>
      )}
    </>
  );
}
