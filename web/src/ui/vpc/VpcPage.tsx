/**
 * A VPC's own page (`#/vpc/@vpc/acme-prod`), drawn from the VPC read once (GET /api/vpc/vpcs/<vpc>,
 * server/vpc_pages.py). The Overview reads like the Lambda function page's: the verdict in one sentence with where to go
 * next, its numbers in one strip, a map of where each private subnet's internet traffic goes, what to fix, numbered,
 * beside the NAT traffic, what runs inside and what it costs. The other tabs are drawn from report
 * blocks. Every tab reads the same page, so moving between them reads nothing. Its problems can each be looked into by the
 * agent, whose case is drawn under the verdict and, folded to a line, on the other tabs (investigate/Investigations).
 */

import type { LucideIcon } from "lucide-preact";
import { Boxes, LayoutDashboard, Network, RotateCw, Route as RouteIcon, ShieldCheck, Waypoints } from "lucide-preact";
import type { ComponentChildren } from "preact";
import { useState } from "preact/hooks";
import type { Service } from "../../api/types";
import type { VpcPage as Page } from "../../api/vpc";
import { ActionsContext, copyText } from "../../blocks/actions";
import { PlainReport } from "../../blocks/Report";
import type { Action } from "../../blocks/types";
import { readAgo } from "../../lib/ago";
import { type DayWindow, dayQuery, daysWords } from "../../lib/dayWindow";
import { monthlyMoney } from "../../lib/functionList";
import { asksOf } from "../../lib/nimAnswers";
import { pageRoute, type Route } from "../../lib/route";
import {
  DAY_LIMITS,
  daysOf,
  OVERVIEW_TAB,
  VPC,
  VPC_KIND,
  VPC_TABS,
  type VpcTab,
  vpcLabelFor,
  vpcPage,
  vpcPageForAction,
  vpcPlaceOfCall,
  vpcTabOf,
  vpcVerdictLinks,
} from "../../lib/vpcPage";
import { ServiceIcon } from "../bits";
import { DaysPicker, PastDays } from "../DaysPicker";
import { Icon } from "../Icon";
import { InvestigationSlot, Investigations } from "../investigate/Investigations";
import { Sparkline } from "../lambda/OverviewCharts";
import { B_NOTE, CRUMBS, GHOST, HEAD, OV, OV_ENTER, PAGETABS, PAGETITLE, QUIET } from "../look";
import { useGlide } from "../motion";
import { Trouble } from "../nim/Said";
import { Counted, Fixes, METER, METER_FILL, STRIP, Stat, VerdictPanel, whole } from "../overview/Parts";
import { RegionTag } from "../RegionPicker";
import { Waiting } from "../scenes/Scene";
import { pointerHandlers, type TipCard, WithTip } from "../TabTip";
import { useRead } from "../useRead";
import { OverviewSide } from "./OverviewSide";
import { VpcMap } from "./VpcMap";

const PERCENT = 100;
const FEW_FREE = 16;

const TAB_ICONS: Record<string, LucideIcon> = {
  [OVERVIEW_TAB]: LayoutDashboard,
  subnets: Network,
  routes: RouteIcon,
  groups: ShieldCheck,
  endpoints: Waypoints,
  inside: Boxes,
};

function TabLink({ name, tab, days, isOn }: { name: string; tab: VpcTab; days: DayWindow; isOn: boolean }) {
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
          href={vpcPage(name, tab.key, days)}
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

function TabBar({ name, picked, days }: { name: string; picked: VpcTab; days: DayWindow }) {
  const bar = useGlide<HTMLElement>({ entersBelow: true });
  return (
    <nav ref={bar} class={PAGETABS} aria-label={`${name}'s tabs`}>
      {VPC_TABS.map((tab) => (
        <TabLink key={tab.key} name={name} tab={tab} days={days} isOn={tab.key === picked.key} />
      ))}
    </nav>
  );
}

function OutStat({ page }: { page: Page }) {
  const { private_subnets: all, getting_out: out } = page.numbers;
  const isShort = out < all;
  return (
    <Stat label="Private subnets that get out" tone={isShort ? "bad" : ""}>
      <dd>
        <Counted value={out} format={whole} />
        <small>{`of ${whole(all)}`}</small>
      </dd>
      {all ? (
        <div class={METER} aria-hidden="true">
          <i
            class={`${METER_FILL}${isShort ? " tw:bg-bad!" : ""}`}
            style={{ width: `${Math.max(2, (out / all) * PERCENT)}%` }}
          />
        </div>
      ) : null}
    </Stat>
  );
}

function FreeStat({ page }: { page: Page }) {
  const { fewest_free: fewest, fewest_free_subnet: subnet } = page.numbers;
  return (
    <Stat label="Fewest free addresses" tone={fewest !== null && fewest < FEW_FREE ? "warn" : ""}>
      <dd>
        {fewest === null ? "—" : <Counted value={fewest} format={whole} />}
        <small>{fewest === null ? "nothing runs here" : subnet}</small>
      </dd>
    </Stat>
  );
}

function NatStat({ page }: { page: Page }) {
  const gb = page.numbers.nat_gb;
  return (
    <Stat label={`Through the NAT, ${daysWords(page)}`}>
      <dd>
        {gb === null ? "—" : <Counted value={gb} format={(value) => value.toFixed(gb >= 10 ? 0 : 1)} />}
        <small>{gb === null ? "not read" : "GB"}</small>
      </dd>
      {page.nat_daily.length > 1 ? <Sparkline values={page.nat_daily.map((day) => day.gb)} /> : null}
    </Stat>
  );
}

function Strip({ page }: { page: Page }) {
  return (
    <dl class={`${STRIP} ${OV_ENTER}`} style={{ "--aa-step": 1 }}>
      <OutStat page={page} />
      <FreeStat page={page} />
      <NatStat page={page} />
      <Stat label="Running inside">
        <dd>
          <Counted value={page.numbers.things} format={whole} />
          <small>things</small>
        </dd>
      </Stat>
      <Stat label="Cost a month">
        <dd>
          <Counted value={page.monthly} format={monthlyMoney} />
          <small>estimate</small>
        </dd>
      </Stat>
    </dl>
  );
}

function Notes({ page }: { page: Page }) {
  const unread = Object.entries(page.errors).map(
    ([part, code]) => `Its ${part} couldn't be read (${code}): README lists the read-only permissions.`,
  );
  return (
    <>
      {unread.map((note) => (
        <p key={note} class={`${B_NOTE} aa-b-warn`}>
          {note}
        </p>
      ))}
    </>
  );
}

function OverviewBody({ page, names, offered }: { page: Page; names: string[]; offered: Set<string> }) {
  return (
    <>
      <VerdictPanel
        verdict={page.verdict}
        asks={asksOf(page.answers)}
        findings={page.findings}
        links={vpcVerdictLinks(page)}
      />
      <Strip page={page} />
      <Notes page={page} />
      <VpcMap page={page} />
      <div
        id="aa-vpc-fixes"
        class="aa-ov-columns tw:grid tw:grid-cols-[minmax(0,1fr)_320px] tw:gap-5 tw:items-start tw:mt-1"
      >
        <Fixes
          findings={page.findings}
          passing={page.passing}
          empty="Nothing to fix: every subnet where something runs gets out."
          pageFor={(action) => vpcPageForAction(names, action, page)}
          labelFor={vpcLabelFor}
          offered={offered}
        />
        <OverviewSide page={page} />
      </div>
      {page.notes.map((note) => (
        <p key={note} class={QUIET}>
          {note}
        </p>
      ))}
    </>
  );
}

function TabBody({ tab, page, names, offered }: { tab: VpcTab; page: Page; names: string[]; offered: Set<string> }) {
  if (!tab.table) {
    return (
      <>
        <PastDays days={page} now="Its subnets, routes and what runs there" />
        <OverviewBody page={page} names={names} offered={offered} />
      </>
    );
  }
  return (
    <div class="aa-vpc-table tw:mt-1">
      <InvestigationSlot />
      <PlainReport report={page.tables[tab.table]} service={VPC} />
    </div>
  );
}

function sizeWords(page: Page): string {
  const subnets = page.map.zones.reduce((sum, row) => sum + row.subnets.length, 0);
  const zones = page.map.zones.length;
  return `${page.vpc.cidr} · ${subnets} subnet${subnets === 1 ? "" : "s"} in ${zones} zone${zones === 1 ? "" : "s"}`;
}

interface ControlsProps {
  page: Page | null;
  picker: ComponentChildren;
  reading: boolean;
  onRead: () => void;
}

function Controls({ page, picker, reading, onRead }: ControlsProps) {
  return (
    <div class="aa-ov-controls tw:flex tw:flex-wrap tw:items-center tw:gap-2">
      {picker}
      {page ? <span class="tw:text-muted tw:text-[.86rem]">{sizeWords(page)}</span> : null}
      <span class="tw:ml-auto" />
      {page ? <span class={QUIET}>{`Read ${readAgo(page.read_at)}`}</span> : null}
      <button type="button" class={GHOST} disabled={reading} onClick={onRead}>
        {reading ? (
          "Reading…"
        ) : (
          <>
            <Icon of={RotateCw} />
            Read again
          </>
        )}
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
        {" › one VPC"}
      </p>
      <h1 class={PAGETITLE}>
        <ServiceIcon service={service} />
        <code>{page?.vpc.label ?? name}</code>
        {page ? <RegionTag code={page.vpc.region} /> : null}
        <button
          class={GHOST}
          type="button"
          title="Copy the call that shows this VPC in a notebook cell"
          onClick={() => copyText(`ui.vpc_info('${name}')`)}
        >
          Copy as cell
        </button>
      </h1>
    </div>
  );
}

function useActions(service: Service, names: string[], days: DayWindow) {
  const offered = new Set(service.commands.map((command) => command.name));
  const run = (action: Action) => {
    const onPage = vpcPageForAction(names, action, days);
    const route = onPage ?? vpcPlaceOfCall(action);
    if (route) location.hash = route;
  };
  return { offered, run };
}

/** The page of the VPC `route` names, on the tab it asks for. */
export function VpcPage({ service, route }: { service: Service; route: Route }) {
  const name = route.name;
  const tab = vpcTabOf(route.args);
  const days = daysOf(route.args);
  const [readings, setReadings] = useState(0);
  const base = `api/${VPC}/vpcs/${encodeURIComponent(name)}?${new URLSearchParams(dayQuery(days))}`;
  const read = useRead<Page>(readings ? `${base}&refresh=true&n=${readings}` : base);
  const page = read.data;
  const names = page ? [name, page.vpc.label, page.vpc.id, page.vpc.name].filter(Boolean) : [name];
  const actions = useActions(service, names, days);
  return (
    <ActionsContext.Provider value={actions}>
      <Head service={service} name={name} page={page} />
      <TabBar name={name} picked={tab} days={days} />
      <div class={`${OV} aa-vpc`}>
        <Controls
          page={page}
          picker={
            tab.key === OVERVIEW_TAB ? (
              <DaysPicker
                id="aa-vpc-time"
                days={days}
                limits={DAY_LIMITS}
                hrefFor={(args) => pageRoute(VPC, VPC_KIND, name, args)}
                disabled={read.reading}
              />
            ) : null
          }
          reading={read.reading}
          onRead={() => setReadings(readings + 1)}
        />
        {read.error ? <Trouble>{`Couldn't read ${name}: ${read.error}`}</Trouble> : null}
        {!page && read.reading ? (
          <Waiting service="vpc">
            Reading its subnets, route tables, gateways, endpoints and the NAT gateways' traffic…
          </Waiting>
        ) : null}
        {page ? (
          <Investigations key={name} service={VPC} name={name} tab={tab.key}>
            <TabBody tab={tab} page={page} names={names} offered={actions.offered} />
          </Investigations>
        ) : null}
      </div>
    </ActionsContext.Provider>
  );
}
