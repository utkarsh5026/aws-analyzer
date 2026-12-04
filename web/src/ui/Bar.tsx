/**
 * The bar along the top: the name, the tabs (ui/TabStrip.tsx), the list of every tab and the results waiting to be
 * looked at (ui/OpenTabs.tsx), the commands running (each with its progress and a Stop), the search (Ctrl K), the
 * Appearance menu (light or dark, and the colour scheme) and what the server reads.
 */

import { Sparkles, Square } from "lucide-preact";
import { VERSION } from "../api/client";
import { runningJobs, stopJob, type TrackedJob } from "../jobs";
import { AGENT_PAGE } from "../lib/agent";
import { progressText } from "../lib/progress";
import { catalog, currentRoute, finderOpen } from "../state";
import { AppearanceMenu } from "./Appearance";
import { Icon } from "./Icon";
import { GHOST, SPIN } from "./look";
import { OpenTabs, ReadyTabs } from "./OpenTabs";
import { RegionTag } from "./RegionPicker";
import { TabMenu } from "./TabMenu";
import { TabStrip } from "./TabStrip";
import { useDetailsMenu } from "./useDetailsMenu";

const JOB = [
  "aa-job tw:grid tw:grid-cols-[minmax(0,1fr)_auto]",
  "tw:[grid-template-areas:'call_stop'_'progress_stop'] tw:gap-[2px_10px] tw:items-center tw:py-2",
  "tw:px-2.5 tw:rounded-[7px] tw:[.aa-job_+_&]:border-t tw:[.aa-job_+_&]:border-t-line",
].join(" ");
const JOB_CALL = [
  "aa-job-call tw:[grid-area:call] tw:flex tw:items-center tw:gap-2 tw:min-w-0 tw:text-ink",
  "tw:no-underline tw:[&_code]:overflow-hidden tw:[&_code]:text-ellipsis tw:[&_code]:whitespace-nowrap",
  "tw:[&_code]:[font:.82rem_var(--mono)] tw:[&:hover_code]:text-accent",
].join(" ");
const JOBS = [
  "aa-jobs tw:relative tw:[&_summary]:flex tw:[&_summary]:items-center tw:[&_summary]:gap-2",
  "tw:[&_summary]:py-1 tw:[&_summary]:px-2.5 tw:[&_summary]:border tw:[&_summary]:border-line-2",
  "tw:[&_summary]:rounded-[7px] tw:[&_summary]:bg-surface tw:[&_summary]:text-ink",
  "tw:[&_summary]:text-[.82rem] tw:[&_summary]:cursor-pointer tw:[&_summary]:list-none",
  "tw:[&_summary]:whitespace-nowrap tw:[&_summary::-webkit-details-marker]:hidden",
].join(" ");
const JOBS_LIST = [
  "aa-jobs-list tw:absolute tw:right-0 tw:top-[calc(100%_+_6px)] tw:z-30 tw:[&]:w-[min(520px,90vw)]",
  "tw:m-0 tw:p-1.5 tw:list-none tw:border tw:border-line tw:rounded-[10px] tw:bg-surface",
  "tw:[box-shadow:0_8px_24px_rgba(43,38,34,.12)]",
].join(" ");
const BAR = [
  "aa-bar tw:[:where(&)_:is(a,button,input,select):focus-visible]:[outline:2px_solid_var(--focus)]",
  "tw:[:where(&)_:is(a,button,input,select):focus-visible]:[outline-offset:2px]",
  "tw:[:where(&)_:is(a,button,input,select):focus-visible]:rounded-md",
  "tw:[:where(&)_code]:[font-feature-settings:'calt'_0,'liga'_0]",
  "tw:[:where(&)_:is(code,kbd,pre)]:font-mono tw:[:where(&)_:is(code,kbd,pre)]:text-[.9em]",
  "tw:[:where(&)_a]:text-accent tw:[:where(&):is(html_*)_button]:[font:inherit]",
  "tw:[:where(&)_button]:text-inherit tw:sticky tw:top-0 tw:z-5 tw:flex tw:items-center tw:gap-3.5",
  "tw:h-13 tw:py-0 tw:px-5 tw:bg-paper tw:border-b tw:border-b-line",
].join(" ");
const BRAND = [
  "aa-brand tw:flex tw:flex-none tw:items-center tw:gap-2.5 tw:text-ink tw:no-underline",
  "tw:font-semibold",
].join(" ");
const MARK = [
  "aa-mark tw:[.aa-brand_&]:w-5.5 tw:[.aa-brand_&]:h-5.5",
  "tw:[.aa-brand_&]:[background:var(--brand-mark)_center_/_contain_no-repeat]",
].join(" ");
const VER = [
  "aa-ver tw:[.aa-brand_&]:text-muted tw:[.aa-brand_&]:font-normal tw:[.aa-brand_&]:text-[.85em]",
  "tw:[@media(max-width:820px)]:hidden",
].join(" ");
const FIND = [
  "aa-find tw:flex tw:items-center tw:justify-between tw:gap-3.5 tw:flex-none tw:pt-[5px] tw:pr-2",
  "tw:pb-[5px] tw:pl-3 tw:border tw:border-line-2 tw:rounded-lg tw:bg-surface tw:text-muted",
  "tw:cursor-pointer tw:text-left tw:hover:border-accent tw:[@media(max-width:820px)]:[&_kbd]:hidden",
].join(" ");
const WHERE = [
  "aa-where tw:text-muted tw:text-[.85em] tw:whitespace-nowrap tw:[@media(max-width:1360px)]:hidden",
  "tw:[@media(max-width:820px)]:hidden",
].join(" ");

const ASK = [
  "aa-ask-agent tw:relative tw:flex tw:flex-none tw:items-center tw:gap-1.5 tw:h-8 tw:px-3.5 tw:rounded-full",
  "tw:overflow-hidden tw:no-underline tw:text-surface tw:font-semibold tw:text-[.84rem] tw:bg-accent",
  "tw:[box-shadow:0_6px_16px_-8px_var(--accent)] tw:hover:bg-accent-deep",
  "tw:[transition:background-color_.15s,transform_.15s] tw:active:scale-[.97] tw:motion-reduce:[transition:none]",
  "tw:before:[content:''] tw:before:absolute tw:before:inset-0 tw:before:pointer-events-none",
  "tw:before:[background:linear-gradient(100deg,transparent_30%,rgba(255,255,255,.35)_50%,transparent_70%)_0_0/250%_100%]",
  "tw:before:[animation:aa-sheen_4.5s_ease-in-out_infinite] tw:motion-reduce:before:hidden",
  "tw:[&.aa-here]:bg-accent-soft tw:[&.aa-here]:text-accent tw:[&.aa-here]:[box-shadow:none] tw:[&.aa-here]:before:hidden",
  "tw:[@media(max-width:820px)]:[&_span]:hidden",
].join(" ");

/** The way to the agent, always in the bar, a light passing over it now and then. */
function AskAgent() {
  const isHere = currentRoute().service === AGENT_PAGE;
  return (
    <a class={`${ASK}${isHere ? " aa-here" : ""}`} href={`#/${AGENT_PAGE}`} aria-current={isHere ? "page" : undefined}>
      <Sparkles size={15} strokeWidth={2} aria-hidden="true" />
      <span>Ask the agent</span>
    </a>
  );
}

/** Where the page reads: the server's region with its flag and place, its profile, and that it's read-only. */
function Where() {
  if (!catalog.value) return null;
  const { region, profile } = catalog.value;
  return (
    <>
      Region: {region ? <RegionTag code={region} /> : "boto3's default"}
      {profile ? ` · profile ${profile}` : ""} · read-only
    </>
  );
}

function RunningJob({ job }: { job: TrackedJob }) {
  const service = catalog.value?.services.find((each) => each.key === job.service);
  return (
    <li class={JOB}>
      <a href={job.target} class={JOB_CALL} title={`Open ${job.call}`}>
        {service ? <img src={`static/icons/${service.icon}.svg`} alt="" width={16} height={16} /> : null}
        <code>{job.call}</code>
      </a>
      <span class="aa-job-progress tw:[grid-area:progress] tw:text-muted tw:text-[.78rem]">
        {job.progress ? progressText(job.progress) : "Starting…"}
      </span>
      <button
        type="button"
        class={GHOST}
        disabled={job.stopping}
        onClick={() => stopJob(job.id)}
        aria-label={`Stop ${job.call}`}
      >
        {job.stopping ? (
          "Stopping…"
        ) : (
          <>
            <Icon of={Square} />
            Stop
          </>
        )}
      </button>
    </li>
  );
}

/** The commands still running, wherever they were started: a count in the bar that opens to the list. */
function RunningJobs() {
  const menu = useDetailsMenu();
  const running = runningJobs();
  if (!running.length) return null;
  return (
    <details class={JOBS} ref={menu}>
      <summary title="Commands still running">
        <span class={SPIN} aria-hidden="true" />
        {`${running.length} running`}
      </summary>
      <ul class={JOBS_LIST}>
        {running.map((job) => (
          <RunningJob key={job.id} job={job} />
        ))}
      </ul>
    </details>
  );
}

export function Bar() {
  const openFinder = () => {
    if (catalog.value) finderOpen.value = true;
  };
  return (
    <header class={BAR}>
      <a class={BRAND} href="#/" title={`aws-analyzer ${VERSION}`}>
        <span class={MARK} aria-hidden="true" />
        aws-analyzer <span class={VER}>{VERSION}</span>
      </a>
      <TabStrip />
      <OpenTabs />
      <ReadyTabs />
      <RunningJobs />
      <AskAgent />
      <button class={FIND} type="button" id="find" aria-keyshortcuts="Control+K Meta+K" onClick={openFinder}>
        <span>Search</span>
        <kbd>Ctrl K</kbd>
      </button>
      <AppearanceMenu />
      <span class={WHERE} id="where">
        <Where />
      </span>
      <TabMenu />
    </header>
  );
}
