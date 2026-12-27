/**
 * SQS, SNS and EventBridge's page, a tab at a time (`#/messaging/overview`, `queues`, `topics`, `rules`,
 * `dead_letters`), drawn from the region read once (GET /api/messaging/overview, server/messaging_pages.py), so moving
 * between them reads nothing. The Overview reads like the Lambda function page's: the verdict in one sentence with
 * where to go next, its numbers in one strip, the region as a map of where messages go, the senders a policy keeps out
 * with the command that lets them in, what to fix, numbered, beside the dead letters, what waits and what it costs.
 * The other tabs are lists, the ones that need a look first, each line opening the thing's own page (ThingPage.tsx).
 */

import type { LucideIcon } from "lucide-preact";
import { ArchiveX, Inbox, LayoutDashboard, Megaphone, Workflow } from "lucide-preact";
import type { MessagingPage as Page } from "../../api/messaging";
import type { Service } from "../../api/types";
import { ActionsContext, copyText } from "../../blocks/actions";
import { type DayWindow, dayQuery, daysWords } from "../../lib/dayWindow";
import { monthlyMoney } from "../../lib/functionList";
import {
  DEAD_TAB,
  daysOf,
  durationWords,
  MESSAGING,
  MESSAGING_TABS,
  type MessagingTab,
  messagingLabelFor,
  messagingPage,
  messagingPlaceOfCall,
  messagingTabOf,
  messagingVerdictLinks,
  OVERVIEW_TAB,
  QUEUES_TAB,
  RULES_TAB,
  TOPICS_TAB,
  tabCount,
} from "../../lib/messagingPage";
import { routeFor } from "../../lib/route";
import { ServiceIcon } from "../bits";
import { PastDays } from "../DaysPicker";
import { Icon } from "../Icon";
import { Sparkline } from "../lambda/OverviewCharts";
import { CRUMBS, GHOST, HEAD, OV, OV_ENTER, PAGETABS, PAGETITLE } from "../look";
import { useGlide } from "../motion";
import { Trouble } from "../nim/Said";
import { Counted, Fixes, METER, METER_FILL, STRIP, Stat, VerdictPanel, whole } from "../overview/Parts";
import { RegionTag } from "../RegionPicker";
import { Waiting } from "../scenes/Scene";
import { pointerHandlers, type TipCard, WithTip } from "../TabTip";
import { DeadLetters } from "./DeadLetters";
import { FlowMap } from "./FlowMap";
import { Queues, Rules, Topics } from "./Lists";
import { OverviewSide } from "./OverviewSide";
import { Controls, LetThemIn, Notes, useMessagingActions, useRegionRead } from "./parts";

const PERCENT = 100;
const COUNT = [
  "aa-mx-count tw:ml-1 tw:py-px tw:px-1.5 tw:rounded-full tw:font-mono tw:text-[.7rem] tw:font-medium",
  "tw:bg-paper-2 tw:text-muted tw:[&.aa-bad]:bg-bad-soft tw:[&.aa-bad]:text-bad",
].join(" ");

const TAB_ICONS: Record<string, LucideIcon> = {
  [OVERVIEW_TAB]: LayoutDashboard,
  [QUEUES_TAB]: Inbox,
  [TOPICS_TAB]: Megaphone,
  [RULES_TAB]: Workflow,
  [DEAD_TAB]: ArchiveX,
};

function TabLink({ tab, page, days, isOn }: { tab: MessagingTab; page: Page | null; days: DayWindow; isOn: boolean }) {
  const drawing = TAB_ICONS[tab.key] ?? LayoutDashboard;
  const count = page ? tabCount(page, tab) : null;
  const isBad = tab.key === DEAD_TAB && Boolean(count);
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
          href={messagingPage(tab.key, days)}
          class={isOn ? "aa-on" : ""}
          aria-current={isOn ? "page" : undefined}
        >
          <Icon of={drawing} />
          {tab.label}
          {count === null ? null : <span class={`${COUNT}${isBad ? " aa-bad" : ""}`}>{whole(count)}</span>}
        </a>
      )}
    </WithTip>
  );
}

function TabBar({ picked, page, days }: { picked: MessagingTab; page: Page | null; days: DayWindow }) {
  const bar = useGlide<HTMLElement>({ entersBelow: true });
  return (
    <nav ref={bar} class={PAGETABS} aria-label="Messaging's tabs">
      {MESSAGING_TABS.map((tab) => (
        <TabLink key={tab.key} tab={tab} page={page} days={days} isOn={tab.key === picked.key} />
      ))}
    </nav>
  );
}

function failedShare(page: Page): string {
  const { failed, attempted } = page.numbers;
  if (!failed || !attempted) return "";
  return `${((failed / attempted) * PERCENT).toFixed(1)}% of ${whole(attempted)}`;
}

function FailedStat({ page }: { page: Page }) {
  const { failed, attempted } = page.numbers;
  return (
    <Stat label="Failed deliveries" tone={failed ? "bad" : ""}>
      <dd>
        {failed === null ? "—" : <Counted value={failed} format={whole} />}
        <small>{failed === null ? "not read" : failedShare(page) || "SNS and EventBridge"}</small>
      </dd>
      {failed && attempted ? (
        <div class={METER} aria-hidden="true">
          <i class={`${METER_FILL} tw:bg-bad!`} style={{ width: `${Math.max(2, (failed / attempted) * PERCENT)}%` }} />
        </div>
      ) : null}
    </Stat>
  );
}

function DeadStat({ page }: { page: Page }) {
  const { dead, dead_left_s: left } = page.numbers;
  return (
    <Stat label="In dead-letter queues" tone={dead ? "bad" : ""}>
      <dd>
        <Counted value={dead} format={whole} />
        <small>{dead && left !== null ? `oldest gone in ${durationWords(left)}` : "messages"}</small>
      </dd>
    </Stat>
  );
}

function Strip({ page }: { page: Page }) {
  const { numbers } = page;
  return (
    <dl class={`${STRIP} ${OV_ENTER}`} style={{ "--aa-step": 1 }}>
      <Stat label={`Arrived in queues, ${daysWords(page)}`}>
        <dd>
          <Counted value={numbers.arrived} format={whole} />
        </dd>
        {numbers.daily.length > 1 ? <Sparkline values={numbers.daily.map((day) => day.arrived)} /> : null}
      </Stat>
      <FailedStat page={page} />
      <DeadStat page={page} />
      <Stat label="Waiting, nothing reads" tone={numbers.unread ? "warn" : ""}>
        <dd>
          <Counted value={numbers.unread} format={whole} />
          <small>{numbers.unread_queue || "messages"}</small>
        </dd>
      </Stat>
      <Stat label="Cost a month">
        <dd>
          {page.monthly === null ? "—" : <Counted value={page.monthly} format={monthlyMoney} />}
          <small>{page.monthly === null ? "not estimated" : "estimate"}</small>
        </dd>
      </Stat>
    </dl>
  );
}

function OverviewBody({ page, offered }: { page: Page; offered: Set<string> }) {
  return (
    <>
      <VerdictPanel verdict={page.verdict} findings={page.findings} links={messagingVerdictLinks(page)} />
      <Strip page={page} />
      <Notes notes={page.notes} />
      <FlowMap page={page} />
      <LetThemIn letIns={page.let_in} />
      <div class="aa-ov-columns tw:grid tw:grid-cols-[minmax(0,1fr)_320px] tw:gap-5 tw:items-start tw:mt-1">
        <Fixes
          findings={page.findings}
          passing={page.passing}
          empty="Nothing to fix in the region's queues, topics and rules."
          pageFor={(action) => messagingPlaceOfCall(action, page)}
          labelFor={messagingLabelFor}
          offered={offered}
        />
        <OverviewSide page={page} />
      </div>
    </>
  );
}

interface BodyProps {
  tab: MessagingTab;
  page: Page;
  args: Record<string, string>;
  offered: Set<string>;
}

function TabBody({ tab, page, args, offered }: BodyProps) {
  if (tab.key === OVERVIEW_TAB) return <OverviewBody page={page} offered={offered} />;
  return (
    <>
      <Notes notes={page.notes} />
      {tab.key === QUEUES_TAB ? <Queues page={page} args={args} /> : null}
      {tab.key === TOPICS_TAB ? <Topics page={page} args={args} /> : null}
      {tab.key === RULES_TAB ? <Rules page={page} args={args} /> : null}
      {tab.key === DEAD_TAB ? <DeadLetters page={page} args={args} /> : null}
    </>
  );
}

function sizeWords(page: Page): string {
  const { queues, topics, rules } = page.numbers;
  const plural = (count: number, one: string) => `${count} ${one}${count === 1 ? "" : "s"}`;
  return `${plural(queues, "queue")} · ${plural(topics, "topic")} · ${plural(rules, "rule")}`;
}

function Head({ service, page, tab }: { service: Service; page: Page | null; tab: MessagingTab }) {
  const call = tab.key === DEAD_TAB ? "ui.dead_letters()" : "ui.overview()";
  return (
    <div class={`${HEAD} aa-pagehead`}>
      <p class={CRUMBS}>
        <a href="#/">Services</a>
        {` › ${service.title} › ${tab.label}`}
      </p>
      <h1 class={PAGETITLE}>
        <ServiceIcon service={service} />
        Messaging
        {page ? <RegionTag code={page.region} /> : null}
        <button
          class={GHOST}
          type="button"
          title="Copy the call that shows this in a notebook cell"
          onClick={() => copyText(call)}
        >
          Copy as cell
        </button>
      </h1>
    </div>
  );
}

/** The region's page on the tab `tabKey`. */
export function MessagingTabPage({
  service,
  args,
  tabKey,
}: {
  service: Service;
  args: Record<string, string>;
  tabKey: string;
}) {
  const tab = messagingTabOf(tabKey);
  const days = daysOf(args);
  const base = `api/${MESSAGING}/overview?${new URLSearchParams(dayQuery(days))}`;
  const read = useRegionRead<Page>(base);
  const page = read.data;
  const actions = useMessagingActions(service, days);
  return (
    <ActionsContext.Provider value={actions}>
      <Head service={service} page={page} tab={tab} />
      <TabBar picked={tab} page={page} days={days} />
      <div class={`${OV} aa-mx`}>
        <Controls
          about={page ? sizeWords(page) : ""}
          readAt={page?.read_at ?? ""}
          reading={read.reading}
          onRead={read.onRead}
          days={days}
          hrefFor={(args) => routeFor(MESSAGING, tab.key, args)}
        />
        <PastDays days={days} now="What's waiting, and every setting," />
        {read.error ? <Trouble>{`Couldn't read the region: ${read.error}`}</Trouble> : null}
        {!page && read.reading ? (
          <Waiting service="messaging">
            Reading every queue, topic and rule, their CloudWatch numbers and what Lambda reads…
          </Waiting>
        ) : null}
        {page ? <TabBody tab={tab} page={page} args={args} offered={actions.offered} /> : null}
      </div>
    </ActionsContext.Provider>
  );
}
