/**
 * A Redshift warehouse's own page (`#/redshift/@warehouse/cluster/orders-dw`), a cluster or a Serverless workgroup, drawn
 * from one read (GET /api/redshift/warehouse, server/redshift_pages.py). The Overview says how it stands in one
 * sentence, then its numbers in one strip, how hard it worked hour by hour, and what to fix beside where its queries'
 * time goes and its cost. Queries, Events and Settings read nothing more.
 */

import type { LucideIcon } from "lucide-preact";
import { LayoutDashboard, ListTree, RotateCw, SlidersHorizontal, Timer } from "lucide-preact";
import type { ComponentChildren } from "preact";
import { useState } from "preact/hooks";
import type { WarehousePage as Page } from "../../api/redshift";
import type { Service } from "../../api/types";
import { ActionsContext } from "../../blocks/actions";
import { readAgo } from "../../lib/ago";
import { type DayWindow, inDays } from "../../lib/dayWindow";
import { percentWords } from "../../lib/ecs";
import { monthlyMoney } from "../../lib/functionList";
import { asksOf } from "../../lib/nimAnswers";
import {
  DAY_LIMITS,
  daysOf,
  EVENTS_TAB,
  isServerless,
  kindWords,
  nameOfRef,
  OVERVIEW_TAB,
  pageAddress,
  QUERIES_TAB,
  REDSHIFT,
  rpuWords,
  SETTINGS_TAB,
  shareWords,
  storedWords,
  tabsFor,
  verdictLinks,
  WAREHOUSE_KIND,
  type WarehouseTab,
  warehousePage,
  warehouseTabOf,
} from "../../lib/redshift";
import { diskTone, waitingTone } from "../../lib/redshiftList";
import { pageRoute, type Route } from "../../lib/route";
import { ServiceIcon } from "../bits";
import { DaysPicker, PastDays } from "../DaysPicker";
import { Icon } from "../Icon";
import { B_NOTE, CRUMBS, GHOST, HEAD, OV, OV_ENTER, PAGETABS, PAGETITLE, QUIET } from "../look";
import { useGlide } from "../motion";
import { Trouble } from "../nim/Said";
import { Counted, Fixes, METER, METER_FILL, STRIP, Stat, VerdictPanel, whole } from "../overview/Parts";
import { RegionTag } from "../RegionPicker";
import { Waiting } from "../scenes/Scene";
import { pointerHandlers, type TipCard, WithTip } from "../TabTip";
import { useRead } from "../useRead";
import { EventsTab } from "./EventsTab";
import { QueriesTab } from "./QueriesTab";
import { SettingsTab } from "./SettingsTab";
import { UseChart } from "./UseChart";
import { WarehouseSide } from "./WarehouseSide";

const TAB_ICONS: Record<string, LucideIcon> = {
  [OVERVIEW_TAB]: LayoutDashboard,
  [QUERIES_TAB]: Timer,
  [EVENTS_TAB]: ListTree,
  [SETTINGS_TAB]: SlidersHorizontal,
};

function TabLink({ name, tab, days, isOn }: { name: string; tab: WarehouseTab; days: DayWindow; isOn: boolean }) {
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
          href={warehousePage(name, tab.key, days)}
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

function TabBar({ name, picked, days }: { name: string; picked: WarehouseTab; days: DayWindow }) {
  const bar = useGlide<HTMLElement>({ entersBelow: true });
  return (
    <nav ref={bar} class={PAGETABS} aria-label={`${nameOfRef(name)}'s tabs`}>
      {tabsFor(name).map((tab) => (
        <TabLink key={tab.key} name={name} tab={tab} days={days} isOn={tab.key === picked.key} />
      ))}
    </nav>
  );
}

function WaitingStat({ page }: { page: Page }) {
  const { waiting } = page.numbers;
  return (
    <Stat label="Queries wait" tone={waitingTone(waiting)}>
      <dd>
        {shareWords(waiting)}
        <small>{waiting === null ? "no queries" : "of their time"}</small>
      </dd>
    </Stat>
  );
}

/** A cluster's CPU and how full its disk is. */
function ClusterStats({ page }: { page: Page }) {
  const { cpu_average: cpu, cpu_peak: peak, disk, stored_gb: stored } = page.numbers;
  const tone = diskTone(disk);
  return (
    <>
      <Stat label="CPU">
        <dd>
          {cpu === null ? "—" : <Counted value={cpu} format={percentWords} />}
          <small>{peak === null ? "no numbers" : `on average, ${percentWords(peak)} at most`}</small>
        </dd>
      </Stat>
      <Stat label="Disk" tone={tone}>
        <dd>
          {disk === null ? "—" : <Counted value={disk} format={percentWords} />}
          <small>{stored === null ? "no numbers" : `full, ${storedWords(stored)}`}</small>
        </dd>
        {disk === null ? null : (
          <div class={METER} aria-hidden="true">
            <i class={`${METER_FILL}${tone ? " tw:bg-bad!" : ""}`} style={{ width: `${Math.min(disk, 100)}%` }} />
          </div>
        )}
      </Stat>
    </>
  );
}

/** What a workgroup used and stores. */
function ServerlessStats({ page }: { page: Page }) {
  const { rpu_hours: used, most_rpus: most, stored_gb: stored } = page.numbers;
  return (
    <>
      <Stat label="RPU-hours used">
        <dd>
          {used === null ? "—" : <Counted value={used} format={rpuWords} />}
          <small>{most ? `at most ${whole(most)} RPUs at once` : inDays(page)}</small>
        </dd>
      </Stat>
      <Stat label="Data">
        <dd>{storedWords(stored)}</dd>
      </Stat>
    </>
  );
}

function Strip({ page }: { page: Page }) {
  const { idle, monthly } = page.numbers;
  return (
    <dl class={`${STRIP} ${OV_ENTER}`} style={{ "--aa-step": 1 }}>
      <WaitingStat page={page} />
      {isServerless(page.warehouse.ref) ? <ServerlessStats page={page} /> : <ClusterStats page={page} />}
      <Stat label="In use">
        <dd>
          {shareWords(idle === null ? null : 1 - idle)}
          <small>{idle === null ? "no numbers" : "of the hours"}</small>
        </dd>
      </Stat>
      <Stat label="Cost a month">
        <dd>
          {monthly === null ? "—" : <Counted value={monthly} format={monthlyMoney} />}
          <small>{monthly === null ? "not known" : "estimate"}</small>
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
      <UseChart page={page} />
      <div class="aa-ov-columns tw:grid tw:grid-cols-[minmax(0,1fr)_320px] tw:gap-5 tw:items-start tw:mt-1">
        <Fixes
          findings={page.findings}
          passing={page.passing}
          empty="Nothing to fix."
          pageFor={() => null}
          labelFor={() => ""}
          offered={new Set()}
        />
        <WarehouseSide page={page} />
      </div>
    </>
  );
}

function TabBody({ tab, page }: { tab: WarehouseTab; page: Page }) {
  if (tab.key === QUERIES_TAB) return <QueriesTab page={page} />;
  if (tab.key === EVENTS_TAB) return <EventsTab page={page} />;
  if (tab.key === SETTINGS_TAB) return <SettingsTab page={page} />;
  return <OverviewBody page={page} />;
}

interface ControlsProps {
  page: Page | null;
  picker: ComponentChildren;
  reading: boolean;
  onRead: () => void;
}

function Controls({ page, picker, reading, onRead }: ControlsProps) {
  const about = page
    ? [kindWords(page.warehouse.ref), page.warehouse.size, page.warehouse.database].filter(Boolean).join(" · ")
    : "";
  return (
    <div class="aa-ov-controls tw:flex tw:flex-wrap tw:items-center tw:gap-2">
      {picker}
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
        {` › ${isServerless(name) ? "Serverless" : "Clusters"}`}
      </p>
      <h1 class={PAGETITLE}>
        <ServiceIcon service={service} />
        <code>{page?.warehouse.name ?? nameOfRef(name)}</code>
        {page ? <RegionTag code={page.warehouse.region} /> : null}
      </h1>
    </div>
  );
}

const NO_ACTIONS = { offered: new Set<string>(), run: () => {} };

/** The page of the warehouse `route` names, on the tab it asks for. */
export function WarehousePage({ service, route }: { service: Service; route: Route }) {
  const name = route.name;
  const tab = warehouseTabOf(route.args);
  const days = daysOf(route.args);
  const readsDays = tab.key === OVERVIEW_TAB || tab.key === QUERIES_TAB;
  const [readings, setReadings] = useState(0);
  const address = pageAddress(name, days, readings > 0);
  const read = useRead<Page>(readings ? `${address}&n=${readings}` : address);
  const page = read.data;
  return (
    <ActionsContext.Provider value={NO_ACTIONS}>
      <Head service={service} name={name} page={page} />
      <TabBar name={name} picked={tab} days={days} />
      <div class={`${OV} aa-rs`}>
        <Controls
          page={page}
          picker={
            readsDays ? (
              <DaysPicker
                id="aa-rs-time"
                days={days}
                limits={DAY_LIMITS}
                hrefFor={(args) =>
                  pageRoute(REDSHIFT, WAREHOUSE_KIND, name, tab.key === OVERVIEW_TAB ? args : { tab: tab.key, ...args })
                }
                disabled={read.reading}
              />
            ) : null
          }
          reading={read.reading}
          onRead={() => setReadings(readings + 1)}
        />
        {read.error ? <Trouble>{`Couldn't read ${nameOfRef(name)}: ${read.error}`}</Trouble> : null}
        {!page && read.reading ? (
          <Waiting service="redshift">
            Reading its settings, a week of its numbers and what Redshift says of it…
          </Waiting>
        ) : null}
        {page ? (
          <>
            {page.notes.map((note) => (
              <p key={note} class={`${B_NOTE} aa-b-warn`}>
                {note}
              </p>
            ))}
            {readsDays ? <PastDays days={page} now="Its settings" /> : null}
            <TabBody tab={tab} page={page} />
          </>
        ) : null}
      </div>
    </ActionsContext.Provider>
  );
}
