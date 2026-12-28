/**
 * The bar along the top, in two rows so nothing in it fights for room. The first holds the controls, each 32px tall on
 * one centre line: the name (as wide as the side column, so the search starts where the page does), the search
 * (Ctrl K), the commands running (each with its progress and a Stop), the results waiting to be looked at, what the
 * server reads, the agent, the notifications (notifications/Bell.tsx), what's new and the Appearance menu. The second holds only the tabs (ui/TabStrip.tsx), the full width,
 * with the list of every tab (ui/OpenTabs.tsx) at its end.
 */

import { Hourglass, Search, Square } from "lucide-preact";
import { sessions } from "../agentSessions";
import { VERSION } from "../api/client";
import { runningJobs, stopJob, type TrackedJob } from "../jobs";
import { accessOf } from "../lib/access";
import { AGENT_PAGE } from "../lib/agent";
import { sessionsBadge } from "../lib/agentSessions";
import { progressText } from "../lib/progress";
import { regionOf } from "../lib/regions";
import { askOpen, catalog, currentRoute, finderOpen, openAgent, signIn, toggleAsk } from "../state";
import { AppearanceMenu } from "./Appearance";
import { AgentMark } from "./agent/parts";
import { shownFocus } from "./agent/shownFocus";
import { Icon } from "./Icon";
import { themed } from "./lambda/EditorTheme";
import { GHOST, SPIN, SR } from "./look";
import { UpdateNews } from "./news/UpdateNews";
import { Bell } from "./notifications/Bell";
import { OpenTabs, ReadyTabs } from "./OpenTabs";
import { RegionTag } from "./RegionPicker";
import { TabMenu } from "./TabMenu";
import { TabStrip } from "./TabStrip";
import { useDetailsMenu } from "./useDetailsMenu";

const JOB = [
  "aa-job tw:grid tw:grid-cols-[minmax(0,1fr)_auto]",
  "tw:[grid-template-areas:'call_stop'_'progress_stop'] tw:gap-[2px_10px] tw:items-center tw:py-2",
  "tw:px-2.5 tw:rounded-lg tw:[.aa-job_+_&]:border-t tw:[.aa-job_+_&]:border-t-line",
].join(" ");
const JOB_CALL = [
  "aa-job-call tw:[grid-area:call] tw:flex tw:items-center tw:gap-2 tw:min-w-0 tw:text-ink",
  "tw:no-underline tw:[&_code]:overflow-hidden tw:[&_code]:text-ellipsis tw:[&_code]:whitespace-nowrap",
  "tw:[&_code]:[font:.82rem_var(--mono)] tw:[&:hover_code]:text-accent",
].join(" ");
const JOBS = [
  "aa-jobs tw:relative tw:[&_summary]:flex tw:[&_summary]:items-center tw:[&_summary]:gap-2",
  "tw:[&_summary]:h-8 tw:[&_summary]:px-3 tw:[&_summary]:border tw:[&_summary]:border-line-2",
  "tw:[&_summary]:rounded-lg tw:[&_summary]:bg-surface tw:[&_summary]:text-ink",
  "tw:[&_summary]:text-[.82rem] tw:[&_summary]:cursor-pointer tw:[&_summary]:list-none",
  "tw:[&_summary]:whitespace-nowrap tw:[&_summary::-webkit-details-marker]:hidden",
].join(" ");
const JOBS_LIST = [
  "aa-jobs-list tw:absolute tw:right-0 tw:top-[calc(100%_+_6px)] tw:z-30 tw:[&]:w-[min(520px,90vw)]",
  "tw:m-0 tw:p-1.5 tw:list-none tw:border tw:border-line tw:rounded-lg tw:bg-surface",
  "tw:[box-shadow:0_8px_24px_rgba(20,32,28,.12)]",
].join(" ");
const BAR = [
  "aa-bar tw:[:where(&)_:is(a,button,input,select):focus-visible]:[outline:2px_solid_var(--focus)]",
  "tw:[:where(&)_:is(a,button,input,select):focus-visible]:[outline-offset:2px]",
  "tw:[:where(&)_:is(a,button,input,select):focus-visible]:rounded-md",
  "tw:[:where(&)_code]:[font-feature-settings:'calt'_0,'liga'_0]",
  "tw:[:where(&)_:is(code,kbd,pre)]:font-mono tw:[:where(&)_:is(code,kbd,pre)]:text-[.9em]",
  "tw:[:where(&)_a]:text-accent tw:[:where(&):is(html_*)_button]:[font:inherit]",
  "tw:[:where(&)_button]:text-inherit tw:sticky tw:top-0 tw:z-5 tw:flex tw:flex-col tw:h-[var(--bar)]",
  "tw:[&.aa-slim]:h-[39px] tw:[&.aa-slim]:text-ink",
  "tw:bg-paper tw:border-b tw:border-b-line",
].join(" ");
const TOP = "aa-bar-top tw:flex tw:items-center tw:gap-2 tw:h-12 tw:flex-none tw:pr-5";
const TAB_ROW = "aa-bar-tabs tw:flex tw:items-end tw:gap-2 tw:min-h-0 tw:flex-1 tw:pl-3 tw:pr-5";
const BRAND = [
  "aa-brand tw:flex tw:flex-none tw:items-center tw:gap-2.5 tw:w-(--side) tw:pl-5 tw:text-ink",
  "tw:no-underline tw:font-semibold",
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
  "aa-find tw:flex tw:items-center tw:gap-2.5 tw:[flex:0_1_360px] tw:min-w-[160px] tw:h-8 tw:ml-[30px]",
  "tw:mr-auto tw:pr-1.5 tw:pl-3 tw:border tw:border-line-2 tw:rounded-lg tw:bg-surface tw:text-muted",
  "tw:text-[.85rem] tw:cursor-pointer tw:text-left tw:hover:border-accent tw:[&>span]:flex-1 tw:[&>span]:truncate",
  "tw:[&_kbd]:py-0.5 tw:[&_kbd]:px-1.5 tw:[&_kbd]:border tw:[&_kbd]:border-line tw:[&_kbd]:rounded-sm",
  "tw:[&_kbd]:bg-paper tw:[&_kbd]:text-[.72rem] tw:[@media(max-width:820px)]:[&_kbd]:hidden",
].join(" ");
const WHERE = [
  "aa-where tw:flex tw:items-center tw:gap-2 tw:h-8 tw:px-2 tw:text-muted tw:text-[.8rem] tw:whitespace-nowrap",
  "tw:[&_svg]:flex-none tw:[@media(max-width:960px)]:hidden",
  "tw:[@media(max-width:820px)]:hidden",
].join(" ");
/** The demo's pill: always in sight, so made-up numbers are never taken for an account's. */
const DEMO = "aa-demo tw:text-accent-deep tw:font-semibold";

const ASK = [
  "aa-ask-agent tw:flex tw:flex-none tw:items-center tw:gap-2 tw:h-8 tw:px-3 tw:rounded-lg tw:no-underline",
  "tw:border tw:border-line-2 tw:bg-surface tw:text-ink tw:font-medium tw:text-[.84rem] tw:cursor-pointer",
  "tw:[&_svg]:text-accent tw:hover:border-accent tw:[transition:border-color_.15s] tw:motion-reduce:[transition:none]",
  "tw:[&.aa-here]:border-accent tw:[&.aa-here]:bg-accent-soft tw:[&.aa-here]:text-accent-deep",
  "tw:[@media(max-width:820px)]:[&_span]:hidden",
].join(" ");

/** The way to the agent, always in the bar: the drawer beside a page it can be asked about, else its own page. */
function AskAgent() {
  const focus = shownFocus();
  if (focus) {
    const isOpen = askOpen.value;
    return (
      <button
        type="button"
        class={`${ASK}${isOpen ? " aa-here" : ""}`}
        aria-expanded={isOpen}
        title={isOpen ? "Close the agent" : `Ask about ${focus.title}`}
        onClick={() => toggleAsk()}
      >
        <AgentMark size={22} />
        <span>Ask the agent</span>
      </button>
    );
  }
  const isHere = currentRoute().service === AGENT_PAGE;
  return (
    <a class={`${ASK}${isHere ? " aa-here" : ""}`} href={`#/${AGENT_PAGE}`} aria-current={isHere ? "page" : undefined}>
      <AgentMark size={22} />
      <span>Ask the agent</span>
    </a>
  );
}

const AGENTS = [
  "aa-agents tw:flex tw:flex-none tw:items-center tw:gap-2 tw:h-8 tw:px-3 tw:rounded-lg tw:border tw:border-line-2",
  "tw:bg-surface tw:text-ink tw:text-[.82rem] tw:no-underline tw:whitespace-nowrap tw:hover:border-accent",
  "tw:[&.aa-warn]:border-warn tw:[&.aa-warn]:bg-warn-soft tw:[&.aa-warn]:font-medium",
].join(" ");

/** How the agent's sessions stand, wherever the page is: how many need the user, else how many are at work. */
function AgentsAtWork() {
  const badge = sessionsBadge(sessions.value ?? []);
  if (!badge) return null;
  const { text, tone, target } = badge;
  return (
    <a
      class={`${AGENTS}${tone === "warn" ? " aa-warn" : ""}`}
      href={target}
      title="The agent's sessions"
      onClick={(event) => {
        event.preventDefault();
        openAgent(target);
      }}
    >
      {tone === "warn" ? <Icon of={Hourglass} alone /> : <span class={SPIN} aria-hidden="true" />}
      <span>
        <span class={SR}>The agent: </span>
        {text}
      </span>
    </a>
  );
}

/** Where the page reads: the server's region and its profile; pointing at it says the place and what it may do. */
function Where() {
  if (!catalog.value) return null;
  const { region, profile, uploads, demo } = catalog.value;
  const access = accessOf(uploads, demo);
  const who = signIn.value?.who ? `Signed in as ${signIn.value.who}. ` : "";
  const place = region ? `${regionOf(region).place} (${region}). ` : "";
  return (
    <span class={WHERE} id="where" title={`${place}${who}${access.label}: ${access.about}`}>
      {region ? <RegionTag code={region} codeOnly plain /> : "no region yet"}
      {profile ? <span>{`profile ${profile}`}</span> : null}
      <span class={demo ? DEMO : SR}>{access.label}</span>
    </span>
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

/** The page's name, its search, what's running, where it reads and the agent. */
function TopRow() {
  const openFinder = () => {
    if (catalog.value?.region) finderOpen.value = true;
  };
  return (
    <div class={TOP}>
      <a class={BRAND} href="#/" title={`aws-analyzer ${VERSION}`}>
        <span class={MARK} aria-hidden="true" />
        aws-analyzer <span class={VER}>{VERSION}</span>
      </a>
      <button
        class={FIND}
        type="button"
        id="find"
        title="Search names, or paste an ARN or s3:// path"
        aria-keyshortcuts="Control+K Meta+K"
        onClick={openFinder}
      >
        <Icon of={Search} />
        <span>Search or paste a path</span>
        <kbd>Ctrl K</kbd>
      </button>
      <RunningJobs />
      <ReadyTabs />
      <Where />
      <AgentsAtWork />
      <AskAgent />
      {catalog.value?.region ? <Bell /> : null}
      <UpdateNews />
      <AppearanceMenu />
    </div>
  );
}

/** The bar; `isSlim` keeps its row of tabs alone, in the code editor's colours, over the editor. */
export function Bar({ isSlim = false }: { isSlim?: boolean }) {
  return (
    <header class={`${BAR}${isSlim ? " aa-slim" : ""}`} {...(isSlim ? themed() : {})}>
      {isSlim ? null : <TopRow />}
      <div class={TAB_ROW}>
        <TabStrip />
        <OpenTabs />
        {isSlim && catalog.value?.region ? <Bell /> : null}
      </div>
      <TabMenu />
    </header>
  );
}
