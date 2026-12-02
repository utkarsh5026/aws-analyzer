/**
 * The bar along the top: the name, the tabs (ui/TabStrip.tsx), the list of every tab and the results waiting to be
 * looked at (ui/OpenTabs.tsx), the commands running (each with its progress and a Stop), the search (Ctrl K), the
 * Appearance menu (light or dark, and the colour scheme) and what the server reads.
 */

import { Square } from "lucide-preact";
import { VERSION } from "../api/client";
import { runningJobs, stopJob, type TrackedJob } from "../jobs";
import { progressText } from "../lib/progress";
import { catalog, finderOpen } from "../state";
import { AppearanceMenu } from "./Appearance";
import { Icon } from "./Icon";
import { OpenTabs, ReadyTabs } from "./OpenTabs";
import { RegionTag } from "./RegionPicker";
import { TabMenu } from "./TabMenu";
import { TabStrip } from "./TabStrip";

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
    <li class="aa-job">
      <a href={job.target} class="aa-job-call" title={`Open ${job.call}`}>
        {service ? <img src={`static/icons/${service.icon}.svg`} alt="" width={16} height={16} /> : null}
        <code>{job.call}</code>
      </a>
      <span class="aa-job-progress">{job.progress ? progressText(job.progress) : "Starting…"}</span>
      <button
        type="button"
        class="aa-ghost"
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
  const running = runningJobs();
  if (!running.length) return null;
  return (
    <details class="aa-jobs">
      <summary title="Commands still running">
        <span class="aa-spin" aria-hidden="true" />
        {`${running.length} running`}
      </summary>
      <ul class="aa-jobs-list">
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
    <header class="aa-bar">
      <a class="aa-brand" href="#/" title={`aws-analyzer ${VERSION}`}>
        <span class="aa-mark" aria-hidden="true" />
        aws-analyzer <span class="aa-ver">{VERSION}</span>
      </a>
      <TabStrip />
      <OpenTabs />
      <ReadyTabs />
      <RunningJobs />
      <button class="aa-find" type="button" id="find" aria-keyshortcuts="Control+K Meta+K" onClick={openFinder}>
        <span>Search</span>
        <kbd>Ctrl K</kbd>
      </button>
      <AppearanceMenu />
      <span class="aa-where" id="where">
        <Where />
      </span>
      <TabMenu />
    </header>
  );
}
