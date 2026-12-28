/**
 * An ECS service's own page (`#/ecs/@service/prod/checkout-api`), drawn from the service read once (GET
 * /api/ecs/service, server/ecs_pages.py). The Overview says whether it's up in one sentence, then its numbers in one
 * strip, its CPU and memory against what a task has, and what to fix beside its deployments and cost. Tasks, Events and
 * Settings read nothing more, but for the log lines of a task that's opened.
 */

import type { LucideIcon } from "lucide-preact";
import { Boxes, LayoutDashboard, ListTree, RotateCw, SlidersHorizontal } from "lucide-preact";
import type { ComponentChildren } from "preact";
import { useState } from "preact/hooks";
import type { EcsPage as Page } from "../../api/ecs";
import type { Service } from "../../api/types";
import { ActionsContext } from "../../blocks/actions";
import { readAgo } from "../../lib/ago";
import { type DayWindow, inDays } from "../../lib/dayWindow";
import {
  DAY_LIMITS,
  daysOf,
  ECS,
  ECS_TABS,
  type EcsTab,
  EVENTS_TAB,
  ecsTabOf,
  isFailed,
  OVERVIEW_TAB,
  pageAddress,
  percentWords,
  SERVICE_KIND,
  SETTINGS_TAB,
  servicePage,
  TASKS_TAB,
  verdictLinks,
} from "../../lib/ecs";
import { monthlyMoney } from "../../lib/functionList";
import { asksOf } from "../../lib/nimAnswers";
import { pageRoute, type Route } from "../../lib/route";
import { ServiceIcon } from "../bits";
import { DaysPicker, PastDays } from "../DaysPicker";
import { Icon } from "../Icon";
import { B_NOTE, CRUMBS, GHOST, HEAD, OV, OV_ENTER, PAGETABS, PAGETITLE, QUIET } from "../look";
import { useGlide } from "../motion";
import { Trouble } from "../nim/Said";
import { KeepMePosted } from "../notifications/KeepMePosted";
import { Counted, Fixes, METER, METER_FILL, STRIP, Stat, VerdictPanel, whole } from "../overview/Parts";
import { RegionTag } from "../RegionPicker";
import { Waiting } from "../scenes/Scene";
import { pointerHandlers, type TipCard, WithTip } from "../TabTip";
import { readAfresh, useRead } from "../useRead";
import { EcsSide } from "./EcsSide";
import { EventsTab } from "./EventsTab";
import { SettingsTab } from "./SettingsTab";
import { TasksTab } from "./TasksTab";
import { UsageChart } from "./UsageChart";

const PERCENT = 100;
const HIGH_MEMORY = 90;
const ROLLING_OUT = "Rolling out";

const TAB_ICONS: Record<string, LucideIcon> = {
  [OVERVIEW_TAB]: LayoutDashboard,
  [TASKS_TAB]: Boxes,
  [EVENTS_TAB]: ListTree,
  [SETTINGS_TAB]: SlidersHorizontal,
};

function TabLink({ name, tab, days, isOn }: { name: string; tab: EcsTab; days: DayWindow; isOn: boolean }) {
  const drawing = TAB_ICONS[tab.key] ?? LayoutDashboard;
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
          href={servicePage(name, tab.key, { days })}
          class={isOn ? "aa-on" : ""}
          aria-current={isOn ? "page" : undefined}
        >
          <Icon of={drawing} />
          {tab.label}
        </a>
      )}
    </WithTip>
  );
}

function TabBar({ name, picked, days }: { name: string; picked: EcsTab; days: DayWindow }) {
  const bar = useGlide<HTMLElement>({ entersBelow: true });
  return (
    <nav ref={bar} class={PAGETABS} aria-label={`${name}'s tabs`}>
      {ECS_TABS.map((tab) => (
        <TabLink key={tab.key} name={name} tab={tab} days={days} isOn={tab.key === picked.key} />
      ))}
    </nav>
  );
}

function RunningStat({ page }: { page: Page }) {
  const { running, desired } = page.numbers;
  const isShort = running < desired;
  return (
    <Stat label="Tasks running" tone={isShort ? "bad" : ""}>
      <dd>
        <Counted value={running} format={whole} />
        <small>{`of ${whole(desired)}`}</small>
      </dd>
      {desired ? (
        <div class={METER} aria-hidden="true">
          <i
            class={`${METER_FILL}${isShort ? " tw:bg-bad!" : ""}`}
            style={{ width: `${Math.min((running / desired) * PERCENT, PERCENT)}%` }}
          />
        </div>
      ) : null}
    </Stat>
  );
}

function ShareStat({
  label,
  percent,
  days,
  tone,
}: {
  label: string;
  percent: number | null;
  days: DayWindow;
  tone: string;
}) {
  return (
    <Stat label={label} tone={tone}>
      <dd>
        {percent === null ? "—" : <Counted value={percent} format={percentWords} />}
        <small>{percent === null ? "no numbers" : inDays(days)}</small>
      </dd>
    </Stat>
  );
}

function Strip({ page }: { page: Page }) {
  const { failed, cpu_peak: cpu, memory_peak: memory, monthly } = page.numbers;
  return (
    <dl class={`${STRIP} ${OV_ENTER}`} style={{ "--aa-step": 1 }}>
      <RunningStat page={page} />
      <Stat label="Tasks failed" tone={failed ? "bad" : ""}>
        <dd>
          <Counted value={failed} format={whole} />
          <small>in the last hour</small>
        </dd>
      </Stat>
      <ShareStat
        label="Memory, highest"
        percent={memory}
        days={page}
        tone={memory !== null && memory >= HIGH_MEMORY ? "bad" : ""}
      />
      <ShareStat label="CPU, highest" percent={cpu} days={page} tone="" />
      <Stat label="Cost a month">
        <dd>
          {monthly === null ? "—" : <Counted value={monthly} format={monthlyMoney} />}
          <small>{monthly === null ? "your instances" : "estimate"}</small>
        </dd>
      </Stat>
    </dl>
  );
}

function OverviewBody({ page }: { page: Page }) {
  return (
    <>
      <VerdictPanel
        verdict={page.verdict}
        asks={asksOf(page.answers)}
        findings={page.findings}
        links={verdictLinks(page)}
      />
      <Strip page={page} />
      <UsageChart page={page} />
      <div class="aa-ov-columns tw:grid tw:grid-cols-[minmax(0,1fr)_320px] tw:gap-5 tw:items-start tw:mt-1">
        <Fixes
          findings={page.findings}
          passing={page.passing}
          empty="Nothing to fix: it runs what it should, with room to spare."
          pageFor={() => null}
          labelFor={() => ""}
          offered={new Set()}
        />
        <EcsSide page={page} />
      </div>
    </>
  );
}

function TabBody({ tab, page, task }: { tab: EcsTab; page: Page; task: string }) {
  if (tab.key === TASKS_TAB) return <TasksTab page={page} opened={task} />;
  if (tab.key === EVENTS_TAB) return <EventsTab page={page} />;
  if (tab.key === SETTINGS_TAB) return <SettingsTab page={page} />;
  return <OverviewBody page={page} />;
}

interface ControlsProps {
  name: string;
  page: Page | null;
  picker: ComponentChildren;
  reading: boolean;
  onRead: () => void;
}

function Controls({ name, page, picker, reading, onRead }: ControlsProps) {
  const about = page
    ? [page.service.launch, page.service.size, page.service.arch, page.service.definition].filter(Boolean).join(" · ")
    : "";
  const rolling = page?.deployments.find((each) => each.is_newest && each.status === ROLLING_OUT);
  return (
    <div class="aa-ov-controls tw:flex tw:flex-wrap tw:items-center tw:gap-2">
      {picker}
      <span class="tw:text-muted tw:text-[.86rem]">{about}</span>
      <span class="tw:ml-auto" />
      {page && rolling ? (
        <KeepMePosted
          thing={{ kind: "deployment", parts: [name, rolling.id] }}
          isOpened
          onEnded={() => readAfresh("api/ecs/")}
        />
      ) : null}
      {page ? <span class={QUIET}>{`Read ${readAgo(page.read_at)}`}</span> : null}
      <button type="button" class={GHOST} disabled={reading} onClick={onRead}>
        <Icon of={RotateCw} />
        {reading ? "Reading…" : "Read again"}
      </button>
    </div>
  );
}

function Head({ service, name, page }: { service: Service; name: string; page: Page | null }) {
  const failed = page?.tasks.filter(isFailed).length ?? 0;
  return (
    <div class={`${HEAD} aa-pagehead`}>
      <p class={CRUMBS}>
        <a href="#/">Services</a>
        {" › "}
        <a href={`#/${service.key}`}>{service.title}</a>
        {` › ${name.split("/")[0] ?? ""}`}
      </p>
      <h1 class={PAGETITLE} title={failed ? `${failed} of its tasks failed in the last hour` : undefined}>
        <ServiceIcon service={service} />
        <code>{page?.service.name ?? name.split("/").at(-1)}</code>
        {page ? <RegionTag code={page.service.region} /> : null}
      </h1>
    </div>
  );
}

const NO_ACTIONS = { offered: new Set<string>(), run: () => {} };

/** The page of the service `route` names, on the tab it asks for. */
export function EcsPage({ service, route }: { service: Service; route: Route }) {
  const name = route.name;
  const tab = ecsTabOf(route.args);
  const days = daysOf(route.args);
  const readsDays = tab.key === OVERVIEW_TAB;
  const [readings, setReadings] = useState(0);
  const address = pageAddress(name, days, readings > 0);
  const read = useRead<Page>(readings ? `${address}&n=${readings}` : address);
  const page = read.data;
  return (
    <ActionsContext.Provider value={NO_ACTIONS}>
      <Head service={service} name={name} page={page} />
      <TabBar name={name} picked={tab} days={days} />
      <div class={`${OV} aa-ecs`}>
        <Controls
          name={name}
          page={page}
          picker={
            readsDays ? (
              <DaysPicker
                id="aa-ecs-time"
                days={days}
                limits={DAY_LIMITS}
                hrefFor={(args) => pageRoute(ECS, SERVICE_KIND, name, args)}
                disabled={read.reading}
              />
            ) : null
          }
          reading={read.reading}
          onRead={() => setReadings(readings + 1)}
        />
        {read.error ? <Trouble>{`Couldn't read ${name}: ${read.error}`}</Trouble> : null}
        {!page && read.reading ? (
          <Waiting service="ecs">Reading its tasks, deployments, task definition and what they use…</Waiting>
        ) : null}
        {page ? (
          <>
            {page.notes.map((note) => (
              <p key={note} class={`${B_NOTE} aa-b-warn`}>
                {note}
              </p>
            ))}
            {readsDays ? <PastDays days={page} now="Its tasks, deployments and settings" /> : null}
            <TabBody tab={tab} page={page} task={route.args.task ?? ""} />
          </>
        ) : null}
      </div>
    </ActionsContext.Provider>
  );
}
