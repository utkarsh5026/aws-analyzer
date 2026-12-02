/**
 * The tabs along the top, kept as a code editor keeps them: Home first, then each service's tabs together behind a
 * chip naming the service (a click folds the group, a right-click closes it). A tab shows what its command is doing:
 * a spinner and a bar while it runs, a dot when it finished, or failed, while you were on another tab. A right-click
 * on a tab closes it, the others, those to its right, its service's or the finished ones; a middle click closes it;
 * Alt+W closes the tab shown and Alt+[ / Alt+] move between tabs.
 */

import { House, X } from "lucide-preact";
import { useEffect } from "preact/hooks";
import type { Catalog } from "../api/types";
import { trackedJobs } from "../jobs";
import { KB_KIND, kbTabOf } from "../lib/kbPages";
import { FIRST_TAB, tabOf } from "../lib/pages";
import { isPage, parseRoute, type Route } from "../lib/route";
import { type TabStatus, tabStatus } from "../lib/tabStatus";
import {
  closeOthers,
  closeService,
  closeTab,
  closeToTheRight,
  closeWhere,
  serviceOf,
  type TabGroup,
  tabGroups,
} from "../lib/tabs";
import { openTabAbout } from "../lib/tabTips";
import { catalog, changeTabs, foldedGroups, tabs, toggleGroup } from "../state";
import { unseen } from "../tabActivity";
import { Icon } from "./Icon";
import { type MenuItem, openMenu } from "./TabMenu";
import { pointerHandlers, type TipCard, WithTip } from "./TabTip";

const NAMING_ARGUMENTS = ["name", "bucket", "table", "uri", "kb"];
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
  "lambda_functions/list": (serviceTitle) => `${serviceTitle} · functions`,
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
}

function shortName(value: string): string {
  const parts = value.replace(/\/$/, "").split("/");
  return value.startsWith("s3://") && parts.length > 3 ? `…/${parts.at(-1)}/` : value;
}

/** 'orders-etl' on a function's main page, 'orders-etl · errors' on another of its commands, else the command. */
function pageLabel(route: Route): string {
  const tab = route.command === `@${KB_KIND}` ? kbTabOf(route.args) : tabOf(route.args);
  const name = shortName(route.name);
  return tab.key === FIRST_TAB ? name : `${name} · ${tab.label.toLowerCase()}`;
}

function tabLabel(route: Route, serviceTitle: string): string {
  if (isPage(route)) return pageLabel(route);
  const naming = NAMING_ARGUMENTS.map((name) => route.args[name]).find(Boolean);
  if (!naming)
    return PAGE_LABELS[`${route.service}/${route.command}`]?.(serviceTitle) ?? (route.command || serviceTitle);
  const name = shortName(naming);
  return MAIN_PAGES.has(route.command) ? name : `${name} · ${route.command}`;
}

/** What a tab shows for its address: what it's about (a function's name, a bucket...) or the page's name. */
export function tabFace(target: string, loaded: Catalog | null): TabFace {
  const route = parseRoute(target);
  const service = loaded?.services.find((each) => each.key === route.service);
  if (!service) return { label: route.service ? route.service : "Home", service: "", icon: null };
  return { label: tabLabel(route, service.title), service: service.title, icon: service.icon };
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

/** The mark before a tab's name: a spinner while it runs, else the service's icon (Home's house). */
export function TabMark({ face, status }: { face: TabFace; status: TabStatus }) {
  if (status.kind === "running") return <span class="aa-spin aa-tab-spin" aria-hidden="true" />;
  return face.icon ? <img src={`static/icons/${face.icon}.svg`} alt="" width={16} height={16} /> : <HomeMark />;
}

/** The dot after a tab's name when its result, or its failure, hasn't been looked at. */
export function TabDot({ status }: { status: TabStatus }) {
  if (status.kind === "ready") return <span class="aa-tab-dot" title="Finished: not looked at yet" />;
  if (status.kind === "failed") return <span class="aa-tab-dot aa-bad" title="Failed: not looked at yet" />;
  return null;
}

function RunBar({ share }: { share: number | null }) {
  if (share === null) return <span class="aa-tab-bar aa-unknown" aria-hidden="true" />;
  return (
    <span class="aa-tab-bar" aria-hidden="true">
      <span style={{ width: `${Math.round(share * 100)}%` }} />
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
    { label: "Close", keys: "Alt W", act: () => changeTabs((now) => closeTab(now, index)) },
    { label: "Close others", disabled: hashes.length <= 2, act: () => changeTabs((now) => closeOthers(now, index)) },
    {
      label: "Close to the right",
      disabled: index >= hashes.length - 1,
      act: () => changeTabs((now) => closeToTheRight(now, index)),
    },
    { divider: true },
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
  const isFolded = foldedGroups.value.has(group.service);
  return [
    { label: isFolded ? "Show the group" : "Fold the group", act: () => toggleGroup(group.service) },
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

/** Where a menu opens: at the pointer, or under the element when a key opened it. */
function menuSpot(event: MouseEvent): { x: number; y: number } {
  if (event.clientX || event.clientY) return { x: event.clientX, y: event.clientY };
  const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
  return { x: box.left, y: box.bottom };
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
    icon: face.icon ? undefined : House,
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
  const onContextMenu = (event: MouseEvent) => {
    if (isHome) return;
    event.preventDefault();
    openMenu(menuSpot(event), tabMenuItems(index), `Tab ${face.label}`);
  };
  const classes = ["aa-tab", isOn ? "aa-on" : "", status.kind !== "quiet" ? `aa-tab-${status.kind}` : ""];
  return (
    <WithTip card={card}>
      {(tip) => (
        <div class={classes.filter(Boolean).join(" ")} {...pointerHandlers(tip)}>
          <a
            role="tab"
            aria-selected={isOn}
            aria-describedby={tip.describedBy}
            href={target}
            class="aa-tab-link"
            onMouseDown={onMouseDown}
            onAuxClick={onAuxClick}
            onContextMenu={onContextMenu}
          >
            <TabMark face={face} status={status} />
            <span>{isHome ? "Home" : face.label}</span>
            <TabDot status={status} />
          </a>
          {isHome ? null : (
            <button type="button" class="aa-tab-close" aria-label={`Close ${face.label}`} onClick={close}>
              <Icon of={X} alone size={13} />
            </button>
          )}
          {status.kind === "running" ? <RunBar share={status.share} /> : null}
        </div>
      )}
    </WithTip>
  );
}

/** A group's chip: the service, how many tabs it holds, and a dot while one runs or waits to be looked at. */
function GroupChip({ group }: { group: TabGroup }) {
  const service = catalog.value?.services.find((each) => each.key === group.service);
  const title = service?.title ?? group.service;
  const isFolded = foldedGroups.value.has(group.service);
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
      class={`aa-tgroup-chip${isFolded ? " aa-folded" : ""}`}
      aria-expanded={!isFolded}
      title={`${isFolded ? "Show" : "Fold"} the ${title} tabs · right-click to close them`}
      onClick={() => toggleGroup(group.service)}
      onContextMenu={onContextMenu}
    >
      {service ? <img src={`static/icons/${service.icon}.svg`} alt="" width={14} height={14} /> : null}
      <span>{title}</span>
      <span class="aa-tgroup-count">{group.count}</span>
      {isRunning ? <span class="aa-tgroup-dot aa-running" title="A command is running" /> : null}
      {!isRunning && isWaiting ? <span class="aa-tgroup-dot" title="A result is waiting to be looked at" /> : null}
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
      const { hashes, active } = tabs.value;
      if (event.code === "KeyW" && active > 0) {
        event.preventDefault();
        changeTabs((now) => closeTab(now, now.active));
      } else if (event.code === "BracketLeft" || event.code === "BracketRight") {
        event.preventDefault();
        const step = event.code === "BracketLeft" ? -1 : 1;
        location.hash = hashes[(active + step + hashes.length) % hashes.length] ?? "#/";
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
  useActiveInSight(active);
  const loaded = catalog.value;
  const home = hashes[0] ?? "#/";
  const drawTab = (index: number) => {
    const target = hashes[index] ?? "";
    return (
      <OpenTab key={target} target={target} index={index} isOn={index === active} face={tabFace(target, loaded)} />
    );
  };
  return (
    <div class="aa-tabs" role="tablist" aria-label="Open tabs">
      <OpenTab key={home} target={home} index={0} isOn={active === 0} face={tabFace(home, loaded)} />
      {tabGroups(hashes).map((group) => {
        const indexes = Array.from({ length: group.count }, (_, offset) => group.first + offset);
        if (group.count < 2) return indexes.map(drawTab);
        const isFolded = foldedGroups.value.has(group.service);
        const shown = isFolded ? indexes.filter((index) => index === active) : indexes;
        return (
          <div key={`group-${group.service}`} class="aa-tgroup">
            <GroupChip group={group} />
            {shown.map(drawTab)}
          </div>
        );
      })}
    </div>
  );
}
