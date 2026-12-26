/**
 * A Glue job's own page (`#/glue/@job/orders-daily-etl`), drawn from the job read once per window (GET /api/glue/job,
 * server/glue_pages.py). The Overview says whether it works in one sentence, then its numbers in one strip, every run
 * as a bar, and what to fix beside what starts it, why runs failed and the cost. Runs and Settings read nothing more.
 */

import type { LucideIcon } from "lucide-preact";
import { LayoutDashboard, ListOrdered, RotateCw, SlidersHorizontal } from "lucide-preact";
import { useMemo, useState } from "preact/hooks";
import type { JobPage as Page } from "../../api/glue";
import type { Service } from "../../api/types";
import { ActionsContext } from "../../blocks/actions";
import { readAgo } from "../../lib/ago";
import { monthlyMoney } from "../../lib/functionList";
import {
  JOB_TABS,
  type JobTab,
  jobAddress,
  jobLinks,
  jobPage,
  jobTabOf,
  jobWindow,
  OVERVIEW_TAB,
  RUNS_TAB,
  SETTINGS_TAB,
  tookTime,
  windowOptions,
} from "../../lib/glue";
import { asksOf } from "../../lib/nimAnswers";
import type { Route } from "../../lib/route";
import type { TimeWindow } from "../../lib/timeWindow";
import { ServiceIcon } from "../bits";
import { Icon } from "../Icon";
import { B_NOTE, CRUMBS, GHOST, HEAD, OV, OV_ENTER, PAGETABS, PAGETITLE, QUIET } from "../look";
import { useGlide } from "../motion";
import { Trouble } from "../nim/Said";
import { Counted, Fixes, STRIP, Stat, VerdictPanel, whole } from "../overview/Parts";
import { RegionTag } from "../RegionPicker";
import { Waiting } from "../scenes/Scene";
import { pointerHandlers, type TipCard, WithTip } from "../TabTip";
import { TimePicker } from "../TimePicker";
import { useRead } from "../useRead";
import { JobSide } from "./JobSide";
import { COLUMNS } from "./parts";
import { RunsChart } from "./RunsChart";
import { RunsTab } from "./RunsTab";
import { SettingsTab } from "./SettingsTab";

type Options = Record<string, string>;

const TAB_ICONS: Record<string, LucideIcon> = {
  [OVERVIEW_TAB]: LayoutDashboard,
  [RUNS_TAB]: ListOrdered,
  [SETTINGS_TAB]: SlidersHorizontal,
};

function TabLink({ name, tab, options, isOn }: { name: string; tab: JobTab; options: Options; isOn: boolean }) {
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
          href={jobPage(name, tab.key, options)}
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

function TabBar({ name, picked, options }: { name: string; picked: JobTab; options: Options }) {
  const bar = useGlide<HTMLElement>({ entersBelow: true });
  return (
    <nav ref={bar} class={PAGETABS} aria-label={`${name}'s tabs`}>
      {JOB_TABS.map((tab) => (
        <TabLink key={tab.key} name={name} tab={tab} options={options} isOn={tab.key === picked.key} />
      ))}
    </nav>
  );
}

function Strip({ page }: { page: Page }) {
  const { runs, failed, going, typical_seconds: typical, longest_seconds: longest } = page.numbers;
  const { cost, failed_cost: failedCost, monthly } = page.numbers;
  return (
    <dl class={`${STRIP} ${OV_ENTER}`} style={{ "--aa-step": 1 }}>
      <Stat label="Runs">
        <dd>
          <Counted value={runs} format={whole} />
          <small>{going ? `${going} going now` : ""}</small>
        </dd>
      </Stat>
      <Stat label="Failed" tone={failed ? "bad" : ""}>
        <dd>
          <Counted value={failed} format={whole} />
          <small>{failed ? `${monthlyMoney(failedCost)} wasted` : ""}</small>
        </dd>
      </Stat>
      <Stat label="Usually takes">
        <dd>
          {tookTime(typical)}
          <small>{longest ? `longest ${tookTime(longest)}` : ""}</small>
        </dd>
      </Stat>
      <Stat label="Cost">
        <dd>
          <Counted value={cost} format={monthlyMoney} />
          <small>in this window</small>
        </dd>
      </Stat>
      <Stat label="Cost a month">
        <dd>
          {monthly === null ? "—" : <Counted value={monthly} format={monthlyMoney} />}
          <small>at this pace</small>
        </dd>
      </Stat>
    </dl>
  );
}

function OverviewBody({ page, options }: { page: Page; options: Options }) {
  return (
    <>
      <VerdictPanel
        verdict={page.verdict}
        asks={asksOf(page.answers)}
        findings={page.findings}
        links={jobLinks(page, options)}
      />
      <Strip page={page} />
      <RunsChart page={page} />
      <div class={COLUMNS}>
        <Fixes
          findings={page.findings}
          passing={page.passing}
          empty="Nothing to fix: it works, and nothing it's paid for goes to waste."
          pageFor={() => null}
          labelFor={() => ""}
          offered={new Set()}
        />
        <JobSide page={page} options={options} />
      </div>
    </>
  );
}

interface ControlsProps {
  page: Page | null;
  window: TimeWindow;
  reading: boolean;
  onPick: (window: TimeWindow) => void;
  onRead: () => void;
}

function Controls({ page, window, reading, onPick, onRead }: ControlsProps) {
  const about = page ? [page.job.kind, page.job.version, page.job.size].filter(Boolean).join(" · ") : "";
  return (
    <div class="aa-ov-controls tw:flex tw:flex-wrap tw:items-center tw:gap-3">
      <TimePicker id="aa-gl-time" value={window} onPick={onPick} disabled={reading} />
      <span class="tw:text-muted tw:text-[.86rem]">{about}</span>
      <span class="tw:ml-auto" />
      {page ? <span class={QUIET}>{`Read ${readAgo(page.read_at)}`}</span> : null}
      <button type="button" class={GHOST} disabled={reading} onClick={onRead}>
        <Icon of={RotateCw} />
        {reading ? "Reading…" : "Read again"}
      </button>
    </div>
  );
}

function Head({ service, name, page }: { service: Service; name: string; page: Page | null }) {
  return (
    <div class={`${HEAD} aa-pagehead`}>
      <p class={CRUMBS}>
        <a href="#/">Services</a>
        {" › "}
        <a href={`#/${service.key}`}>{service.title}</a>
      </p>
      <h1 class={PAGETITLE}>
        <ServiceIcon service={service} />
        <code>{name}</code>
        {page ? <RegionTag code={page.job.region} /> : null}
      </h1>
    </div>
  );
}

function TabBody({ tab, page, args, options }: { tab: JobTab; page: Page; args: Options; options: Options }) {
  if (tab.key === RUNS_TAB) return <RunsTab page={page} args={args} options={options} />;
  if (tab.key === SETTINGS_TAB) return <SettingsTab page={page} />;
  return <OverviewBody page={page} options={options} />;
}

const NO_ACTIONS = { offered: new Set<string>(), run: () => {} };

/** The page of the job `route` names, on the tab and over the window it asks for. */
export function JobPage({ service, route }: { service: Service; route: Route }) {
  const { name, args } = route;
  const tab = jobTabOf(args);
  const { since = "", until = "" } = args;
  const [readings, setReadings] = useState(0);
  const window = useMemo(() => jobWindow({ since, until }, new Date()), [since, until]);
  const options = windowOptions(window);
  const base = useMemo(() => jobAddress(name, window, new Date()), [name, window]);
  const read = useRead<Page>(readings ? `${base}&refresh=true&n=${readings}` : base);
  const page = read.data;
  return (
    <ActionsContext.Provider value={NO_ACTIONS}>
      <Head service={service} name={name} page={page} />
      <TabBar name={name} picked={tab} options={options} />
      <div class={`${OV} aa-gl`}>
        <Controls
          page={page}
          window={window}
          reading={read.reading}
          onPick={(picked) => {
            location.hash = jobPage(name, tab.key, windowOptions(picked));
          }}
          onRead={() => setReadings(readings + 1)}
        />
        {read.error ? <Trouble>{`Couldn't read ${name}: ${read.error}`}</Trouble> : null}
        {!page && read.reading ? (
          <Waiting service="glue">Reading its settings, what starts it and every run in the window…</Waiting>
        ) : null}
        {page ? (
          <>
            {page.notes.map((note) => (
              <p key={note} class={`${B_NOTE} aa-b-warn`}>
                {note}
              </p>
            ))}
            <TabBody tab={tab} page={page} args={args} options={options} />
          </>
        ) : null}
      </div>
    </ActionsContext.Provider>
  );
}
