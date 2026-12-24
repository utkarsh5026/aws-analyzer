/**
 * The head SageMaker's tabs share: the crumbs, the title, what the tab is about (this notebook, or the whole account)
 * or This machine's own line and controls, and the tabs under it, this notebook's before the account's, each with how
 * many things need a look there once it has been read.
 */

import { signal } from "@preact/signals";
import type { LucideIcon } from "lucide-preact";
import { Box, Coins, Cpu, HardDrive, KeyRound, Rocket, Server, Workflow } from "lucide-preact";
import type { ComponentChildren } from "preact";
import { Fragment } from "preact";
import type { Service } from "../../api/types";
import { readAgo } from "../../lib/ago";
import {
  ACCESS_TAB,
  attentionOn,
  DISK_TAB,
  ENDPOINTS_TAB,
  ENVS_TAB,
  MACHINE_TAB,
  PIPELINES_TAB,
  RUNNING_TAB,
  SAGEMAKER_TABS,
  type SageMakerTab,
  sagemakerPage,
  type TabCount,
  TRAINING_TAB,
} from "../../lib/sagemakerPage";
import { ReadAgain } from "../apigateway/TabParts";
import { ServiceIcon } from "../bits";
import { Icon } from "../Icon";
import { CRUMBS, HEAD, PAGETABS, PAGETITLE, QUIET } from "../look";
import { useGlide } from "../motion";
import { pointerHandlers, type TipCard, WithTip } from "../TabTip";

const COUNT = [
  "aa-sm-count tw:ml-1 tw:py-px tw:px-1.5 tw:rounded-full tw:font-mono tw:text-[.7rem] tw:font-semibold",
  "tw:bg-warn-soft tw:text-warn tw:[&.aa-bad]:bg-bad-soft tw:[&.aa-bad]:text-bad",
].join(" ");
const DIVIDER = "tw:flex-none tw:w-px tw:h-4.5 tw:mx-1.5 tw:self-center tw:bg-line-2";
const TAB_ICONS: Record<string, LucideIcon> = {
  [MACHINE_TAB]: Cpu,
  [DISK_TAB]: HardDrive,
  [ENVS_TAB]: Box,
  [RUNNING_TAB]: Coins,
  [TRAINING_TAB]: Server,
  [ENDPOINTS_TAB]: Rocket,
  [PIPELINES_TAB]: Workflow,
  [ACCESS_TAB]: KeyRound,
};

/** What each tab read since the page was opened counts, kept across tabs. */
const counts = signal<Record<string, TabCount | null>>({});

/** Keeps what a tab's page counts, for its label on every tab. */
export function rememberCount(tab: string, page: unknown) {
  const found = attentionOn(tab, page);
  const known = counts.value[tab];
  if (known?.count === found?.count) return;
  counts.value = { ...counts.value, [tab]: found };
}

function TabLink({ tab, isOn }: { tab: SageMakerTab; isOn: boolean }) {
  const drawing = TAB_ICONS[tab.key] ?? Cpu;
  const count = counts.value[tab.key];
  const card: TipCard = {
    title: tab.label,
    icon: drawing,
    badge: isOn ? "Showing" : undefined,
    about: tab.about,
    shows: tab.shows,
    reads: tab.reads,
  };
  return (
    <WithTip card={card}>
      {(target) => (
        <a
          {...pointerHandlers(target)}
          aria-describedby={target.describedBy}
          href={sagemakerPage(tab.key)}
          class={isOn ? "aa-on" : ""}
          aria-current={isOn ? "page" : undefined}
        >
          <Icon of={drawing} />
          {tab.label}
          {count ? <span class={`${COUNT}${count.isBad ? " aa-bad" : ""}`}>{count.count}</span> : null}
        </a>
      )}
    </WithTip>
  );
}

function TabBar({ picked }: { picked: string }) {
  const bar = useGlide<HTMLElement>({ entersBelow: true });
  return (
    <nav ref={bar} class={PAGETABS} aria-label="SageMaker's tabs">
      {SAGEMAKER_TABS.map((tab, index) => {
        const startsAccount = tab.isAccount && !SAGEMAKER_TABS[index - 1]?.isAccount;
        return (
          <Fragment key={tab.key}>
            {startsAccount ? <i class={DIVIDER} aria-hidden="true" /> : null}
            <TabLink tab={tab} isOn={tab.key === picked} />
          </Fragment>
        );
      })}
    </nav>
  );
}

interface HeadProps {
  service: Service;
  tab: SageMakerTab;
  /** What the crumbs end with, the tab's name when it says none (a training job's name on its page). */
  thing?: string;
  /** The line under the title. */
  line: ComponentChildren;
  /** What stands on the right: This machine's live controls, or when the tab was read. */
  controls: ComponentChildren;
}

export function SageMakerHead({ service, tab, thing, line, controls }: HeadProps) {
  return (
    <>
      <div class={`${HEAD} aa-pagehead tw:flex tw:flex-wrap tw:items-end tw:justify-between tw:gap-4`}>
        <div class="tw:min-w-0">
          <p class={CRUMBS}>
            <a href="#/">Services</a>
            {" › "}
            <a href={`#/${service.key}`}>{service.title}</a>
            {" › "}
            {thing ? <a href={sagemakerPage(tab.key)}>{tab.label}</a> : tab.label}
            {thing ? ` › ${thing}` : ""}
          </p>
          <h1 class={PAGETITLE}>
            <ServiceIcon service={service} />
            {service.title}
          </h1>
          <p class="aa-sm-line tw:m-0 tw:min-h-5 tw:text-muted tw:text-[.84rem]">{line}</p>
        </div>
        {controls}
      </div>
      <TabBar picked={tab.key} />
    </>
  );
}

/** What a tab is about, under the title: only this notebook, or the account's region. */
export function aboutLine(tab: SageMakerTab, region: string): string {
  if (!tab.isAccount) return "Only this notebook, not the rest of the account";
  return `The whole account${region ? ` in ${region}` : ""}, not only this notebook`;
}

/** When a tab was read, and Read again; `children` stand before them (the days it reads). */
export function ReadControls(props: {
  readAt: string;
  reading: boolean;
  onRead: () => void;
  children?: ComponentChildren;
}) {
  return (
    <div class="aa-sm-controls tw:flex tw:items-center tw:gap-2.5">
      {props.children}
      {props.readAt ? <span class={QUIET}>{`Read ${readAgo(props.readAt)}`}</span> : null}
      <ReadAgain reading={props.reading} onRead={props.onRead} />
    </div>
  );
}
