/**
 * SQS, SNS and EventBridge's page (`#/messaging/overview`, and a page per tab: `queues`, `topics`, `rules`,
 * `dead_letters`), drawn from the region read once (GET /api/messaging/overview, server/messaging_pages.py). The
 * Overview reads like the Lambda function page's: the verdict in one sentence with where to go next, its numbers in
 * one strip, the region as a map of where messages go, the senders a policy keeps out with the command that lets them
 * in, what to fix, numbered, beside the dead letters, what waits and what it costs. The other tabs are the notebook's
 * tables as report blocks. Every tab reads the same page, so moving between them reads nothing.
 */

import type { LucideIcon } from "lucide-preact";
import { ArchiveX, Inbox, LayoutDashboard, Megaphone, RotateCw, Workflow } from "lucide-preact";
import type { ComponentType } from "preact";
import { useState } from "preact/hooks";
import type { LetIn, MessagingPage as Page } from "../../api/messaging";
import type { Service } from "../../api/types";
import { ActionsContext, copyText } from "../../blocks/actions";
import { Commands } from "../../blocks/Findings";
import { PlainReport } from "../../blocks/Report";
import type { Action } from "../../blocks/types";
import { readAgo } from "../../lib/ago";
import { monthlyMoney } from "../../lib/functionList";
import { formTextsOf } from "../../lib/kbPages";
import {
  DEAD_TAB,
  daysOf,
  durationWords,
  MESSAGING,
  MESSAGING_TABS,
  type MessagingTab,
  messagingLabelFor,
  messagingPage,
  messagingPageForAction,
  messagingTabOf,
  messagingVerdictLinks,
  OVERVIEW_TAB,
  queuePageFor,
  tabCount,
} from "../../lib/messagingPage";
import { routeFor } from "../../lib/route";
import { ServiceIcon } from "../bits";
import { Icon } from "../Icon";
import { Sparkline } from "../lambda/OverviewCharts";
import {
  B_NOTE,
  CRUMBS,
  GHOST,
  HEAD,
  OV,
  OV_ENTER,
  OV_PANEL,
  OV_PANEL_HEAD,
  PAGETABS,
  PAGETITLE,
  QUIET,
} from "../look";
import { useGlide } from "../motion";
import { Trouble } from "../nim/Said";
import { Counted, Fixes, METER, METER_FILL, STRIP, Stat, VerdictPanel, whole } from "../overview/Parts";
import { RegionTag } from "../RegionPicker";
import { Waiting } from "../scenes/Scene";
import { pointerHandlers, type TipCard, WithTip } from "../TabTip";
import { useRead } from "../useRead";
import { FlowMap } from "./FlowMap";
import { OverviewSide } from "./OverviewSide";

const PERCENT = 100;
const COUNT = [
  "aa-mx-count tw:ml-1 tw:py-px tw:px-1.5 tw:rounded-full tw:font-mono tw:text-[.7rem] tw:font-medium",
  "tw:bg-paper-2 tw:text-muted tw:[&.aa-bad]:bg-bad-soft tw:[&.aa-bad]:text-bad",
].join(" ");

const TAB_ICONS: Record<string, LucideIcon> = {
  [OVERVIEW_TAB]: LayoutDashboard,
  queues: Inbox,
  topics: Megaphone,
  rules: Workflow,
  [DEAD_TAB]: ArchiveX,
};

function TabLink({ tab, page, days, isOn }: { tab: MessagingTab; page: Page | null; days: number; isOn: boolean }) {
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

function TabBar({ picked, page, days }: { picked: MessagingTab; page: Page | null; days: number }) {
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
      <Stat label={`Arrived in queues, ${page.days} days`}>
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

function LetInRow({ letIn }: { letIn: LetIn }) {
  return (
    <li class="tw:flex tw:flex-col tw:gap-1.5 tw:[&+&]:mt-3 tw:[&+&]:pt-3 tw:[&+&]:border-t tw:[&+&]:border-line">
      <p class="tw:m-0 tw:text-[.88rem]">
        <code>{letIn.receiver}</code>
        {` (${letIn.receiver_kind}) keeps `}
        <code>{letIn.senders}</code>
        {" out. This lets them in:"}
      </p>
      <Commands actions={[{ call: letIn.command, cli: true }]} />
      {letIn.note ? <p class="tw:m-0 tw:text-muted tw:text-[.82rem]">{letIn.note}</p> : null}
    </li>
  );
}

function LetThemIn({ page }: { page: Page }) {
  if (!page.let_in.length) return null;
  return (
    <section class={`${OV_PANEL} aa-mx-letin ${OV_ENTER}`} style={{ "--aa-step": 4 }} aria-label="Let them in">
      <div class={OV_PANEL_HEAD}>
        <h2>Let them in</h2>
        <span>the red wires above · each command replaces the queue's or function's whole policy</span>
      </div>
      <ul class="tw:m-0 tw:p-0 tw:list-none">
        {page.let_in.map((letIn) => (
          <LetInRow key={`${letIn.receiver}|${letIn.senders}`} letIn={letIn} />
        ))}
      </ul>
    </section>
  );
}

function Notes({ page }: { page: Page }) {
  return (
    <>
      {page.notes.map((note) => (
        <p key={note} class={`${B_NOTE} aa-b-warn`}>
          {note}
        </p>
      ))}
    </>
  );
}

function OverviewBody({ page, offered }: { page: Page; offered: Set<string> }) {
  return (
    <>
      <VerdictPanel verdict={page.verdict} links={messagingVerdictLinks(page)} />
      <Strip page={page} />
      <Notes page={page} />
      <FlowMap page={page} />
      <LetThemIn page={page} />
      <div class="aa-ov-columns tw:grid tw:grid-cols-[minmax(0,1fr)_320px] tw:gap-5 tw:items-start tw:mt-1">
        <Fixes
          findings={page.findings}
          passing={page.passing}
          empty="Nothing to fix in the region's queues, topics and rules."
          pageFor={(action) => messagingPageForAction(action, page.days)}
          labelFor={messagingLabelFor}
          offered={offered}
        />
        <OverviewSide page={page} />
      </div>
    </>
  );
}

function TabBody({ tab, page, offered }: { tab: MessagingTab; page: Page; offered: Set<string> }) {
  if (!tab.table) return <OverviewBody page={page} offered={offered} />;
  return (
    <div class="aa-mx-table tw:mt-1">
      <PlainReport report={page.tables[tab.table]} service={MESSAGING} />
    </div>
  );
}

function sizeWords(page: Page): string {
  const { queues, topics, rules } = page.numbers;
  const plural = (count: number, one: string) => `${count} ${one}${count === 1 ? "" : "s"}`;
  return `${plural(queues, "queue")} · ${plural(topics, "topic")} · ${plural(rules, "rule")} · the last ${page.days} days`;
}

function Controls({ page, reading, onRead }: { page: Page | null; reading: boolean; onRead: () => void }) {
  return (
    <div class="aa-ov-controls tw:flex tw:flex-wrap tw:items-center tw:gap-2">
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

function useActions(service: Service, days: number) {
  const offered = new Set(service.commands.map((command) => command.name));
  const run = (action: Action) => {
    const onPage = messagingPageForAction(action, days);
    const command = service.commands.find((each) => each.name === action.command);
    const texts = command ? formTextsOf(command, action) : null;
    const route = onPage ?? (command && texts ? routeFor(MESSAGING, command.name, { ...texts, run: "1" }) : null);
    if (route) location.hash = route;
  };
  return { offered, run, pageFor: queuePageFor };
}

function MessagingTabPage({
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
  const [readings, setReadings] = useState(0);
  const base = `api/${MESSAGING}/overview?days=${days}`;
  const read = useRead<Page>(readings ? `${base}&refresh=true&n=${readings}` : base);
  const page = read.data;
  const actions = useActions(service, days);
  return (
    <ActionsContext.Provider value={actions}>
      <Head service={service} page={page} tab={tab} />
      <TabBar picked={tab} page={page} days={days} />
      <div class={`${OV} aa-mx`}>
        <Controls page={page} reading={read.reading} onRead={() => setReadings(readings + 1)} />
        {read.error ? <Trouble>{`Couldn't read the region: ${read.error}`}</Trouble> : null}
        {!page && read.reading ? (
          <Waiting service="messaging">
            Reading every queue, topic and rule, their CloudWatch numbers and what Lambda reads…
          </Waiting>
        ) : null}
        {page ? <TabBody tab={tab} page={page} offered={actions.offered} /> : null}
      </div>
    </ActionsContext.Provider>
  );
}

/** The page drawn on tab `key`, as the component a service page is (ui/pages.ts). */
export function messagingTabPage(key: string): ComponentType<{ service: Service; args: Record<string, string> }> {
  return function TabPage({ service, args }) {
    return <MessagingTabPage service={service} args={args} tabKey={key} />;
  };
}
