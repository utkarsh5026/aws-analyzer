/**
 * SageMaker's page, a tab at a time (`#/sagemaker_env/machine`, `disk`, `envs`, `running`, `training`, `endpoints`,
 * `pipelines`, `access`): This machine followed live, and the rest each read from its own endpoint when it's opened
 * (GET /api/sagemaker_env/<tab>), with the days it reads where it reads a window. What's picked is in the address.
 */

import { useEffect, useState } from "preact/hooks";
import type {
  AccessPage,
  DiskPage,
  EndpointsPage,
  EnvsPage,
  PipelinesPage,
  RunningPage,
  TrainingPage,
} from "../../api/sagemaker";
import type { Service } from "../../api/types";
import {
  ACCESS_TAB,
  DAY_CHOICES,
  DISK_TAB,
  ENDPOINTS_TAB,
  ENVS_TAB,
  MACHINE_TAB,
  PIPELINES_TAB,
  RUNNING_TAB,
  type SageMakerTab,
  sagemakerPage,
  sagemakerTabOf,
  TRAINING_TAB,
  tabAddress,
  tabDays,
} from "../../lib/sagemakerPage";
import { OV } from "../look";
import { Trouble } from "../nim/Said";
import { Waiting } from "../scenes/Scene";
import { useRead } from "../useRead";
import { Access } from "./Access";
import { Disk } from "./Disk";
import { Endpoints } from "./Endpoints";
import { Environments } from "./Environments";
import { aboutLine, ReadControls, rememberCount, SageMakerHead } from "./Head";
import { MachinePage } from "./MachinePage";
import { Pipelines } from "./Pipelines";
import { Running } from "./Running";
import { Training } from "./Training";

const WAITING: Record<string, string> = {
  [DISK_TAB]: "Measuring the folders and files here…",
  [ENVS_TAB]: "Finding the environments and kernels here…",
  [RUNNING_TAB]: "Reading the notebooks, endpoints and jobs that are running…",
  [TRAINING_TAB]: "Reading the training jobs, and why the failed ones failed…",
  [ENDPOINTS_TAB]: "Reading the endpoints and their requests a day…",
  [PIPELINES_TAB]: "Reading the pipelines and their latest runs…",
  [ACCESS_TAB]: "Reading who opened the notebooks from CloudTrail…",
};

interface TabProps {
  service: Service;
  args: Record<string, string>;
  tab: SageMakerTab;
}

function DayPick({ tab, days }: { tab: string; days: number }) {
  return (
    <span class="aa-sm-days tw:inline-flex tw:items-center tw:gap-1">
      {DAY_CHOICES.map((each) => (
        <a
          key={each}
          href={sagemakerPage(tab, { days: String(each) })}
          class={`tw:py-0.5 tw:px-2 tw:rounded-md tw:no-underline tw:text-[.8rem] ${each === days ? "tw:bg-paper-2 tw:text-ink tw:font-semibold" : "tw:text-muted"}`}
          aria-current={each === days ? "true" : undefined}
        >
          {each === 1 ? "1 day" : `${each} days`}
        </a>
      ))}
    </span>
  );
}

function Body({ tab, page, args }: { tab: string; page: unknown; args: Record<string, string> }) {
  if (tab === DISK_TAB) return <Disk page={page as DiskPage} />;
  if (tab === ENVS_TAB) return <Environments page={page as EnvsPage} />;
  if (tab === RUNNING_TAB) return <Running page={page as RunningPage} args={args} />;
  if (tab === TRAINING_TAB) return <Training page={page as TrainingPage} args={args} />;
  if (tab === ENDPOINTS_TAB) return <Endpoints page={page as EndpointsPage} />;
  if (tab === PIPELINES_TAB) return <Pipelines page={page as PipelinesPage} args={args} />;
  return <Access page={page as AccessPage} />;
}

function ReadTab({ service, args, tab }: TabProps) {
  const [readings, setReadings] = useState(0);
  const base = tabAddress(tab.key, args);
  const again = `${base.includes("?") ? "&" : "?"}refresh=true&n=${readings}`;
  const read = useRead<{ read_at: string; region?: string }>(readings ? `${base}${again}` : base);
  const page = read.data;
  const days = tabDays(tab.key, args);
  useEffect(() => {
    if (page) rememberCount(tab.key, page);
  }, [page, tab.key]);
  return (
    <>
      <SageMakerHead
        service={service}
        tab={tab}
        line={aboutLine(tab, page?.region ?? "")}
        controls={
          <ReadControls readAt={page?.read_at ?? ""} reading={read.reading} onRead={() => setReadings(readings + 1)}>
            {days ? <DayPick tab={tab.key} days={days} /> : null}
          </ReadControls>
        }
      />
      <div class={`${OV} aa-sm`}>
        {read.error ? <Trouble>{`Couldn't read ${tab.label.toLowerCase()}: ${read.error}`}</Trouble> : null}
        {!page && read.reading ? <Waiting service="sagemaker_env">{WAITING[tab.key]}</Waiting> : null}
        {page ? <Body tab={tab.key} page={page} args={args} /> : null}
      </div>
    </>
  );
}

/** SageMaker's page on the tab `tabKey`. */
export function SageMakerPage(props: { service: Service; args: Record<string, string>; tabKey: string }) {
  const { service, args, tabKey } = props;
  const tab = sagemakerTabOf(tabKey);
  if (tab.key === MACHINE_TAB) return <MachinePage service={service} args={args} />;
  return <ReadTab key={tab.key} service={service} args={args} tab={tab} />;
}
