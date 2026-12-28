/**
 * The tabs along the top, in a row of their own under the bar's controls, kept as a code editor keeps them: Home
 * first and the Watch tab pinned beside it, then each service's tabs together, told by its icon. A right-click folds a service's
 * tabs into one label, which a click opens again. Tabs narrow as more open, and the ones that still don't fit are in
 * the list at the row's end (ui/OpenTabs.tsx), never cut in half. A tab shows what its command is doing:
 * a spinner and a bar while it runs, a dot when it finished, or failed, while you were on another tab. A right-click
 * on a tab duplicates it or closes it, the others, those to its right, its service's or the finished ones; a middle
 * click closes it; a tab is picked by its place, since a duplicate shows the same address as its original;
 * Alt+W closes the tab shown and Alt+[ / Alt+] move between tabs.
 */

import { Code2, Gift, House, type LucideIcon, X } from "lucide-preact";
import { useEffect } from "preact/hooks";
import type { Catalog } from "../api/types";
import { trackedJobs } from "../jobs";
import { AGENT_PAGE } from "../lib/agent";
import { API_KIND, apiTabOf } from "../lib/apiPage";
import { ATHENA, ATHENA_TABS, GLUE_TABLE_KIND } from "../lib/athenaPage";
import { BEDROCK_TABS } from "../lib/bedrock";
import { S3 } from "../lib/bucketPages";
import { functionsOpen, isWorkspace, NO_FUNCTION } from "../lib/codeWorkspace";
import { ecsTabOf, SERVICE_KIND } from "../lib/ecs";
import { FILE_KIND, fileTabLabel } from "../lib/filePage";
import { JOB_KIND, JOB_RUN_KIND, jobTabOf, shortRunId } from "../lib/glue";
import { ROLE_KIND, roleTabOf } from "../lib/iam";
import { BEDROCK_KB, KB_KIND, kbTabOf } from "../lib/kbPages";
import { MACHINE_KIND, machineTabOf } from "../lib/machinePage";
import { FIRST_TAB, tabOf } from "../lib/pages";
import { DATABASE_KIND, databaseTabOf } from "../lib/rds";
import { nameOfRef, WAREHOUSE_KIND, warehouseTabOf } from "../lib/redshift";
import { isPage, parseRoute, type Route } from "../lib/route";
import { RUN_KIND, shortRun } from "../lib/runPage";
import { ANALYTICS_VIEW, isAnalytics, lookOf, SPACE_LOOK } from "../lib/s3Analytics";
import { SAGEMAKER_TABS, TRAINING_JOB_KIND } from "../lib/sagemakerPage";
import { STORE_KIND, storeTabOf } from "../lib/storePage";
import { TABLE_KIND, tableTabOf } from "../lib/tablePage";
import { type TabStatus, tabStatus } from "../lib/tabStatus";
import {
  closeOthers,
  closeService,
  closeTab,
  closeToTheRight,
  closeWhere,
  itemsThatFit,
  placeBeside,
  serviceOf,
  stripItems,
  type TabGroup,
  tabGroups,
  WATCH_PLACE,
} from "../lib/tabs";
import { openTabAbout } from "../lib/tabTips";
import { SAGEMAKER } from "../lib/thisMachine";
import { OVERVIEW_TAB, VPC_KIND, vpcTabOf } from "../lib/vpcPage";
import { WHATS_NEW_PAGE } from "../lib/whatsNew";
import {
  catalog,
  changeTabs,
  duplicateTabAt,
  foldedGroups,
  switchToTab,
  tabs,
  tabsLeftOut,
  toggleGroup,
} from "../state";
import { unseen } from "../tabActivity";
import { AgentMark } from "./agent/parts";
import { Icon } from "./Icon";
import { SPIN, STROKES } from "./look";
import { useFlip } from "./motion";
import { type MenuItem, menuSpot, openMenu } from "./TabMenu";
import { pointerHandlers, type TipCard, WithTip } from "./TabTip";
import { useWidthOf } from "./useWidth";
import { WatchTab } from "./watch/WatchMarks";

const TAB_DOT = "aa-tab-dot tw:w-2 tw:h-2 tw:rounded-[50%] tw:bg-accent tw:flex-none tw:[&.aa-bad]:bg-bad";
const TAB_BAR = [
  "aa-tab-bar tw:absolute tw:left-2.5 tw:right-2.5 tw:bottom-0.5 tw:h-0.5 tw:overflow-hidden",
  "tw:rounded-xs tw:bg-line tw:[&_span]:absolute tw:[&_span]:left-0 tw:[&_span]:top-0",
  "tw:[&_span]:bottom-0 tw:[&_span]:bg-accent tw:[&_span]:[transition:width_.3s]",
  "tw:motion-reduce:[&_span]:[transition:none]",
].join(" ");
const HALO = [
  "aa-tab-halo tw:relative tw:grid tw:place-items-center tw:flex-none tw:w-4 tw:h-4",
  "tw:[&:is(html_*):is(html_*)]:overflow-visible tw:[&_img]:block",
].join(" ");
const HALO_RING = [
  "aa-tab-spin tw:absolute tw:[.aa-tab-halo>&.aa-tab-spin]:w-[22px] tw:[.aa-tab-halo>&.aa-tab-spin]:h-[22px]",
  "tw:-left-[3px] tw:-top-[3px]",
  "tw:[.aa-tab-halo>&.aa-tab-spin]:[mask:radial-gradient(farthest-side,transparent_calc(100%_-_2px),#000_calc(100%_-_1.5px))]",
].join(" ");
const TAB = [
  "aa-tab tw:[:where(&)]:[transition:background-color_.12s_ease,border-color_.12s_ease,color_.12s_ease]",
  "tw:motion-reduce:[:where(&):is(html_*)]:[transition:none] tw:flex tw:items-center",
  "tw:[flex:0_1_auto] tw:min-w-0 tw:[&.aa-tab-home]:flex-none tw:h-[34px] tw:max-w-[200px] tw:border tw:border-transparent tw:border-b-0 tw:[border-radius:8px_8px_0_0]",
  "tw:hover:bg-paper-2 tw:[&:is(html_*).aa-on]:bg-page tw:[&.aa-on]:border-line tw:relative",
].join(" ");
const TAB_LINK = [
  "aa-tab-link tw:flex tw:items-center tw:gap-2 tw:self-stretch tw:min-w-0 tw:pr-1 tw:pl-3",
  "tw:text-muted tw:no-underline tw:text-[.84rem] tw:[.aa-tab.aa-on_&]:text-ink",
  "tw:[.aa-tab.aa-on_&]:font-semibold tw:[&_span]:overflow-hidden tw:[&_span]:text-ellipsis",
  "tw:[&_span]:whitespace-nowrap tw:[&:is(html_*)_img]:rounded-[3px] tw:[&_img]:flex-none",
  "tw:[.aa-tab:not(.aa-on)_&]:pr-3 tw:[.aa-tab:not(:has(.aa-tab-close))_&]:pr-3 tw:[.aa-tab-ready_&]:text-ink",
  "tw:[.aa-tab-ready_&]:font-semibold tw:[.aa-tab-failed_&]:text-ink",
  "tw:[.aa-tab-failed_&]:font-semibold",
].join(" ");
const TAB_CLOSE = [
  "aa-tab-close tw:mr-1.5 tw:opacity-0 tw:[.aa-tab:is(:hover,:focus-within,.aa-on)_&]:opacity-100",
  "tw:focus-visible:opacity-100 tw:border-0 tw:rounded-sm tw:[background:none] tw:text-muted",
  "tw:text-[1rem] tw:leading-[1.3] tw:cursor-pointer tw:hover:bg-line tw:hover:text-ink tw:grid",
  "tw:[place-items:center] tw:w-5 tw:h-5 tw:p-0 tw:flex-none",
  "tw:[.aa-tab:not(.aa-on)_&]:absolute tw:[.aa-tab:not(.aa-on)_&]:right-0",
  "tw:[.aa-tab:not(.aa-on)_&]:bg-paper-2 tw:[.aa-tab:not(.aa-on)_&]:hover:bg-line",
].join(" ");
const TGROUP_CHIP = [
  "aa-tgroup-chip tw:flex tw:items-center tw:gap-1.5 tw:flex-none tw:h-[34px] tw:mr-0.5 tw:ml-1 tw:px-2",
  "tw:border-0 tw:rounded-md tw:[background:none] tw:text-muted tw:[font:500_.84rem_var(--sans)]",
  "tw:cursor-pointer tw:whitespace-nowrap tw:hover:text-ink",
].join(" ");
const TGROUP_DOT = [
  "aa-tgroup-dot tw:w-[7px] tw:h-[7px] tw:rounded-[50%] tw:bg-accent",
  "tw:[&.aa-running]:[animation:aa-pulse_1s_ease_infinite]",
  "tw:motion-reduce:[&.aa-running]:[animation:none]",
].join(" ");
const TABS = [
  "aa-tabs tw:[flex:1_1_auto] tw:min-w-0 tw:self-stretch tw:flex tw:items-end tw:gap-0.5",
  "tw:relative tw:overflow-x-auto tw:[scrollbar-width:none] tw:-mb-[1px]",
].join(" ");
const TAB_NAME =
  "aa-tab-name tw:flex tw:min-w-0 tw:whitespace-pre tw:[&_.aa-tab-part]:flex-none tw:[&_.aa-tab-part]:whitespace-pre";
/** The room Home and Watch take, and the narrowest a tab is drawn before one goes to the list instead. */
const PINNED_WIDTH = 210;
const NARROWEST_TAB = 150;
const PART_SEPARATOR = " · ";

const NAMING_ARGUMENTS = ["name", "bucket", "table", "uri", "kb", "vpc"];
const MAIN_PAGES = new Set([
  "function_info",
  "bucket_info",
  "table_info",
  "state_machine",
  "api_info",
  "queue_info",
  "topic_info",
  "rule_info",
  "ls",
  "browse",
]);
const PAGE_LABELS: Record<string, (serviceTitle: string) => string> = {
  "s3/browse": (serviceTitle) => `${serviceTitle} · buckets`,
  "lambda_functions/list": (serviceTitle) => serviceTitle,
  "athena/overview": (serviceTitle) => serviceTitle,
  ...Object.fromEntries(
    ATHENA_TABS.slice(1).map((tab) => [`${ATHENA}/${tab.key}`, () => `Athena · ${tab.label.toLowerCase()}`]),
  ),
  "bedrock_kb/kbs": () => "Knowledge bases",
  ...Object.fromEntries(
    BEDROCK_TABS.slice(1).map((tab) => [`${BEDROCK_KB}/${tab.key}`, () => `Bedrock · ${tab.label.toLowerCase()}`]),
  ),
  "ecs/services": () => "ECS services",
  "glue/jobs": () => "Glue jobs",
  "rds/databases": () => "RDS",
  "redshift/warehouses": () => "Redshift",
  "iam/roles": () => "IAM roles",
  "cloudwatch_logs/lines": (serviceTitle) => serviceTitle,
  "cloudwatch_logs/request": () => "Follow a request",
  "cloudwatch_logs/groups": () => "Log groups",
  ...Object.fromEntries(SAGEMAKER_TABS.map((tab) => [`${SAGEMAKER}/${tab.key}`, () => tab.label])),
};
const MIDDLE_BUTTON = 1;
const STATUS_BADGES: Record<TabStatus["kind"], string | undefined> = {
  running: "Running",
  ready: "Ready to look at",
  failed: "Failed",
  quiet: undefined,
};

export interface TabFace {
  label: string;
  /** The service's title ('Lambda'), '' for Home. */
  service: string;
  icon: string | null;
  /** Whether it's the agent's page, marked with its spark. */
  agent?: boolean;
  /** The line icon of a page that's about no service (What's new). */
  drawing?: LucideIcon;
}

function shortName(value: string): string {
  const parts = value.replace(/\/$/, "").split("/");
  return value.startsWith("s3://") && parts.length > 3 ? `…/${parts.at(-1)}/` : value;
}

/** 'orders-etl' on a function's main page, 'orders-etl · errors' on another of its commands, else the command. */
function pageLabel(route: Route): string {
  if (route.command === `@${FILE_KIND}`) return fileTabLabel(route.name, route.args);
  const name = shortName(route.name);
  if (route.command === `@${RUN_KIND}`) return `${route.args.function ?? "run"} · ${shortRun(route.name)}`;
  if (route.command === `@${GLUE_TABLE_KIND}` || route.command === `@${TRAINING_JOB_KIND}`) return name;
  if (route.command === `@${VPC_KIND}`) {
    const vpcTab = vpcTabOf(route.args);
    return vpcTab.key === OVERVIEW_TAB ? name : `${name} · ${vpcTab.label.toLowerCase()}`;
  }
  if (route.command === `@${SERVICE_KIND}`) {
    const ecsTab = ecsTabOf(route.args);
    return ecsTab.key === OVERVIEW_TAB ? name : `${name} · ${ecsTab.label.toLowerCase()}`;
  }
  if (route.command === `@${JOB_RUN_KIND}`) return `${route.args.job ?? "run"} · ${shortRunId(route.name)}`;
  if (route.command === `@${JOB_KIND}`) {
    const jobTab = jobTabOf(route.args);
    return jobTab.key === OVERVIEW_TAB ? name : `${name} · ${jobTab.label.toLowerCase()}`;
  }
  if (route.command === `@${DATABASE_KIND}`) {
    const databaseTab = databaseTabOf(route.args);
    const shortName = nameOfRef(route.name);
    return databaseTab.key === OVERVIEW_TAB ? shortName : `${shortName} · ${databaseTab.label.toLowerCase()}`;
  }
  if (route.command === `@${WAREHOUSE_KIND}`) {
    const warehouseTab = warehouseTabOf(route.args);
    const shortName = nameOfRef(name);
    return warehouseTab.key === OVERVIEW_TAB ? shortName : `${shortName} · ${warehouseTab.label.toLowerCase()}`;
  }
  if (route.command === `@${ROLE_KIND}`) {
    const roleTab = roleTabOf(route.args);
    return roleTab.key === OVERVIEW_TAB ? name : `${name} · ${roleTab.label.toLowerCase()}`;
  }
  if (route.command === `@${API_KIND}`) {
    const apiTab = apiTabOf(route.args);
    return apiTab.key === OVERVIEW_TAB ? name : `${name} · ${apiTab.label.toLowerCase()}`;
  }
  if (route.command === `@${MACHINE_KIND}`) {
    const machineTab = machineTabOf(route.args);
    return machineTab.key === OVERVIEW_TAB ? name : `${name} · ${machineTab.label.toLowerCase()}`;
  }
  if (route.command === `@${TABLE_KIND}`) {
    const tableTab = tableTabOf(route.args);
    return tableTab.key === OVERVIEW_TAB ? name : `${name} · ${tableTab.label.toLowerCase()}`;
  }
  if (route.command === `@${STORE_KIND}`) {
    const storeTab = storeTabOf(route.args);
    return storeTab.key === OVERVIEW_TAB ? name : `${name} · ${storeTab.label.toLowerCase()}`;
  }
  const tab = route.command === `@${KB_KIND}` ? kbTabOf(route.args) : tabOf(route.args);
  return tab.key === FIRST_TAB ? name : `${name} · ${tab.label.toLowerCase()}`;
}

/** 'raw/ · analytics' or 'raw/ · duplicates' for a look of S3's Analytics, 'S3 · analytics' for every bucket's. */
function analyticsLabel(route: Route, serviceTitle: string): string {
  const look = lookOf(route.args);
  const isFirst = look.key === SPACE_LOOK;
  return `${route.args.uri ? shortName(route.args.uri) : serviceTitle} · ${isFirst ? ANALYTICS_VIEW : look.label.toLowerCase()}`;
}

function tabLabel(route: Route, serviceTitle: string): string {
  if (isPage(route)) return pageLabel(route);
  if (route.service === S3 && isAnalytics(route.args)) return analyticsLabel(route, serviceTitle);
  const naming = NAMING_ARGUMENTS.map((name) => route.args[name]).find(Boolean);
  if (!naming)
    return PAGE_LABELS[`${route.service}/${route.command}`]?.(serviceTitle) ?? (route.command || serviceTitle);
  const name = shortName(naming);
  return MAIN_PAGES.has(route.command) ? name : `${name} · ${route.command}`;
}

/** What a tab shows for its address: what it's about (a function's name, a bucket...) or the page's name. */
export function tabFace(target: string, loaded: Catalog | null): TabFace {
  const route = parseRoute(target);
  if (route.service === AGENT_PAGE) return { label: "Agent", service: "", icon: null, agent: true };
  if (route.service === WHATS_NEW_PAGE) return { label: "What's new", service: "", icon: null, drawing: Gift };
  const service = loaded?.services.find((each) => each.key === route.service);
  if (!service) return { label: route.service ? route.service : "Home", service: "", icon: null };
  if (isWorkspace(route)) {
    const count = functionsOpen(NO_FUNCTION, route.args).length;
    const label = count > 1 ? `Code editor · ${count}` : "Code editor";
    return { label, service: service.title, icon: null, drawing: Code2 };
  }
  return { label: tabLabel(route, service.title), service: service.title, icon: service.icon };
}

/** What a group of tabs is called: its service's title, or its page's name when it's about no service. */
export function groupLabel(service: string, loaded: Catalog | null): string {
  const face = tabFace(`#/${service}`, loaded);
  return face.service || face.label;
}

/** What each tab's command is doing now. */
export function statusOf(target: string): TabStatus {
  return tabStatus(target, trackedJobs.value, unseen.value);
}

/** The tabs whose command isn't running. */
function isFinished(target: string): boolean {
  return statusOf(target).kind !== "running";
}

function HomeMark() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 14 14"
      fill="none"
      stroke="currentColor"
      stroke-width="1.5"
      aria-hidden="true"
    >
      <path d="M2 6.5 7 2.5l5 4V12H2Z" />
    </svg>
  );
}

function FaceMark({ face }: { face: TabFace }) {
  if (face.agent) return <AgentMark size={20} />;
  if (face.drawing) return <Icon of={face.drawing} alone />;
  return face.icon ? <img src={`static/icons/${face.icon}.svg`} alt="" width={16} height={16} /> : <HomeMark />;
}

/** The mark before a tab's name: the service's icon (Home's house), circled by a turning ring while it runs. */
export function TabMark({ face, status }: { face: TabFace; status: TabStatus }) {
  if (status.kind !== "running") return <FaceMark face={face} />;
  return (
    <span class={HALO}>
      <FaceMark face={face} />
      <span class={`${SPIN} ${HALO_RING}`} aria-hidden="true" />
    </span>
  );
}

/** The dot after a tab's name when its result, or its failure, hasn't been looked at. */
export function TabDot({ status }: { status: TabStatus }) {
  if (status.kind === "ready") return <span class={TAB_DOT} title="Finished: not looked at yet" />;
  if (status.kind === "failed") return <span class={`${TAB_DOT} aa-bad`} title="Failed: not looked at yet" />;
  return null;
}

function RunBar({ share }: { share: number | null }) {
  if (share === null) return <span class={`${TAB_BAR} aa-unknown ${STROKES}`} aria-hidden="true" />;
  return (
    <span class={TAB_BAR} aria-hidden="true">
      <span style={{ width: `${Math.round(share * 100)}%` }} />
    </span>
  );
}

/** A tab's name, the part of the page it's on ("· logs") kept whole while a long name before it is cut short. */
function TabName({ label }: { label: string }) {
  const at = label.lastIndexOf(PART_SEPARATOR);
  if (at < 0) return <span>{label}</span>;
  return (
    <span class={TAB_NAME}>
      <span>{label.slice(0, at)}</span>
      <span class="aa-tab-part">{label.slice(at)}</span>
    </span>
  );
}

/** The menu a right-click on a tab opens. */
function tabMenuItems(index: number): MenuItem[] {
  const { hashes } = tabs.value;
  const target = hashes[index] ?? "";
  const service = serviceOf(target);
  const serviceTitle = tabFace(target, catalog.value).service;
  const sameService = hashes.filter((each) => serviceOf(each) === service).length;
  const finished = hashes.slice(1).filter(isFinished).length;
  return [
    { label: "Duplicate", act: () => duplicateTabAt(index) },
    { divider: true },
    { label: "Close", keys: "Alt W", act: () => changeTabs((now) => closeTab(now, index)) },
    { label: "Close others", disabled: hashes.length <= 2, act: () => changeTabs((now) => closeOthers(now, index)) },
    {
      label: "Close to the right",
      disabled: index >= hashes.length - 1,
      act: () => changeTabs((now) => closeToTheRight(now, index)),
    },
    { divider: true },
    {
      label: `Fold the ${serviceTitle} tabs`,
      disabled: sameService < 2 || foldedGroups.value.has(service),
      act: () => toggleGroup(service),
    },
    {
      label: `Close all ${serviceTitle} tabs (${sameService})`,
      act: () => changeTabs((now) => closeService(now, service)),
    },
    {
      label: `Close finished tabs (${finished})`,
      disabled: !finished,
      act: () => changeTabs((now) => closeWhere(now, isFinished)),
    },
    { label: "Close all tabs", danger: true, act: () => changeTabs((now) => closeWhere(now, () => true)) },
  ];
}

/** The menu a right-click on a group's chip opens. */
function groupMenuItems(group: TabGroup, title: string): MenuItem[] {
  return [
    { label: "Show the group", act: () => toggleGroup(group.service) },
    {
      label: `Close the ${title} group (${group.count})`,
      act: () => changeTabs((now) => closeService(now, group.service)),
    },
    {
      label: "Close the other groups",
      disabled: tabGroups(tabs.value.hashes).length < 2,
      act: () => changeTabs((now) => closeWhere(now, (each) => serviceOf(each) !== group.service)),
    },
  ];
}

/** A left click with no key held: Ctrl, Shift or Cmd keep the browser's own way of opening the link. */
export function isPlainClick(event: MouseEvent): boolean {
  return event.button === 0 && !event.ctrlKey && !event.shiftKey && !event.metaKey && !event.altKey;
}

function OpenTab({ target, index, isOn, face }: { target: string; index: number; isOn: boolean; face: TabFace }) {
  const isHome = index === 0;
  const route = parseRoute(target);
  const about = openTabAbout(route);
  const withService = face.service && !isPage(route);
  const status = statusOf(target);
  const card: TipCard = {
    title: isHome ? "Home" : face.label,
    picture: face.icon ? `static/icons/${face.icon}.svg` : undefined,
    icon: face.icon || face.agent ? undefined : (face.drawing ?? House),
    isAgent: face.agent,
    badge: STATUS_BADGES[status.kind] ?? (isOn ? "Open now" : undefined),
    kind: withService ? `${face.service} · ${about.kind}` : about.kind,
    facts: about.facts,
    hint: isHome
      ? "Always here; it can't be closed"
      : "Click to switch to it · right-click for more · middle-click closes",
  };
  const close = () => changeTabs((now) => closeTab(now, index));
  const onMouseDown = (event: MouseEvent) => {
    if (event.button === MIDDLE_BUTTON) event.preventDefault();
  };
  const onAuxClick = (event: MouseEvent) => {
    if (event.button !== MIDDLE_BUTTON || isHome) return;
    event.preventDefault();
    close();
  };
  const onClick = (event: MouseEvent) => {
    if (!isPlainClick(event)) return;
    event.preventDefault();
    switchToTab(index);
  };
  const onContextMenu = (event: MouseEvent) => {
    if (isHome) return;
    event.preventDefault();
    openMenu(menuSpot(event), tabMenuItems(index), `Tab ${face.label}`);
  };
  const classes = [
    TAB,
    isHome ? "aa-tab-home" : "",
    isOn ? "aa-on" : "",
    status.kind !== "quiet" ? `aa-tab-${status.kind}` : "",
  ];
  return (
    <WithTip card={card}>
      {(tip) => (
        <div class={classes.filter(Boolean).join(" ")} {...pointerHandlers(tip)}>
          <a
            role="tab"
            aria-selected={isOn}
            aria-describedby={tip.describedBy}
            href={target}
            class={TAB_LINK}
            onClick={onClick}
            onMouseDown={onMouseDown}
            onAuxClick={onAuxClick}
            onContextMenu={onContextMenu}
          >
            <TabMark face={face} status={status} />
            <TabName label={isHome ? "Home" : face.label} />
            <TabDot status={status} />
          </a>
          {isHome ? null : (
            <button type="button" class={TAB_CLOSE} aria-label={`Close ${face.label}`} onClick={close}>
              <Icon of={X} alone size={13} />
            </button>
          )}
          {status.kind === "running" ? <RunBar share={status.share} /> : null}
        </div>
      )}
    </WithTip>
  );
}

/** A folded group's label: the service's icon and name, how many tabs it holds, and a dot while one runs or waits to be looked at. */
function GroupChip({ group }: { group: TabGroup }) {
  const title = groupLabel(group.service, catalog.value);
  const face = tabFace(`#/${group.service}`, catalog.value);
  const members = tabs.value.hashes.slice(group.first, group.first + group.count).map(statusOf);
  const isRunning = members.some((status) => status.kind === "running");
  const isWaiting = members.some((status) => status.kind === "ready" || status.kind === "failed");
  const onContextMenu = (event: MouseEvent) => {
    event.preventDefault();
    openMenu(menuSpot(event), groupMenuItems(group, title), `${title} tabs`);
  };
  return (
    <button
      type="button"
      class={TGROUP_CHIP}
      aria-expanded={false}
      title={`Show the ${title} tabs · right-click to close them`}
      onClick={() => toggleGroup(group.service)}
      onContextMenu={onContextMenu}
    >
      <FaceMark face={face} />
      <span>{title}</span>
      <span class="aa-tgroup-count tw:text-muted tw:font-medium">{group.count}</span>
      {isRunning ? <span class={`${TGROUP_DOT} aa-running`} title="A command is running" /> : null}
      {!isRunning && isWaiting ? <span class={TGROUP_DOT} title="A result is waiting to be looked at" /> : null}
    </button>
  );
}

function isTyping(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))
  );
}

/** Alt+W closes the tab shown, Alt+[ and Alt+] move to the tab before or after it. */
function useTabKeys() {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!event.altKey || event.ctrlKey || event.metaKey || isTyping(event.target)) return;
      const { active } = tabs.value;
      if (event.code === "KeyW" && active > 0) {
        event.preventDefault();
        changeTabs((now) => closeTab(now, now.active));
      } else if (event.code === "BracketLeft" || event.code === "BracketRight") {
        event.preventDefault();
        const step = event.code === "BracketLeft" ? -1 : 1;
        switchToTab(placeBeside(tabs.value, step));
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
}

/** Keeps the tab shown in sight when the strip is wider than the bar. */
function useActiveInSight(active: number) {
  useEffect(() => {
    document.querySelector(".aa-tabs .aa-tab.aa-on")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [active]);
}

export function TabStrip() {
  useTabKeys();
  const { hashes, active } = tabs.value;
  const items = stripItems(tabs.value, foldedGroups.value);
  const strip = useFlip<HTMLDivElement>(hashes.join(" "), ".aa-tab, .aa-tgroup-chip", true);
  const width = useWidthOf(strip);
  const room = width ? Math.floor((width - PINNED_WIDTH) / NARROWEST_TAB) : items.length;
  const shown = itemsThatFit(items, active, room);
  const leftOut = items.length - shown.length;
  useEffect(() => {
    tabsLeftOut.value = leftOut;
  }, [leftOut]);
  useActiveInSight(active);
  const loaded = catalog.value;
  const home = hashes[0] ?? "#/";
  const drawTab = (index: number) => {
    const target = hashes[index] ?? "";
    const copiesBefore = hashes.slice(0, index).filter((each) => each === target).length;
    return (
      <OpenTab
        key={`${target}~${copiesBefore}`}
        target={target}
        index={index}
        isOn={index === active}
        face={tabFace(target, loaded)}
      />
    );
  };
  return (
    <div ref={strip} class={TABS} role="tablist" aria-label="Open tabs">
      <OpenTab key={home} target={home} index={0} isOn={active === 0} face={tabFace(home, loaded)} />
      <WatchTab isOn={active === WATCH_PLACE} />
      {shown.map((item) =>
        item.kind === "tab" ? (
          drawTab(item.index)
        ) : (
          <GroupChip key={`group-${item.group.service}`} group={item.group} />
        ),
      )}
    </div>
  );
}
