/**
 * A queue's, topic's or EventBridge rule's own page (`#/messaging/@queue/orders`, `@topic/orders-events`,
 * `@rule/shop/order-placed`; GET /api/messaging/thing, server/messaging_things.py): whether messages get through it in
 * one sentence, its numbers in one strip, a queue as it is right now (LiveQueue.tsx), the part of the region's map about it, who a policy keeps out and the
 * command that lets them in, what to fix, what sends to it and what it reaches, its days, and its settings in plain
 * words. It comes from the read the region's page keeps, so opening one after another reads
 * nothing but a queue's counts, followed live.
 */

import { useEffect } from "preact/hooks";
import type { Neighbour, ThingPage as Page, QueueSample, Setting, StripNumber, ThingStory } from "../../api/messaging";
import type { Service } from "../../api/types";
import { ActionsContext, copyText } from "../../blocks/actions";
import { type DayWindow, dayQuery } from "../../lib/dayWindow";
import { monthlyMoney } from "../../lib/functionList";
import { liveStrip } from "../../lib/liveQueue";
import {
  ANY_KIND,
  daysOf,
  durationWords,
  MESSAGING,
  messagingLabelFor,
  messagingPage,
  messagingPlaceOfCall,
  messagingTabOf,
  openingRoute,
  tabOfKind,
  thingLinks,
  thingPage,
} from "../../lib/messagingPage";
import { asksOf } from "../../lib/nimAnswers";
import { pageRoute, type Route } from "../../lib/route";
import { PANEL, PANEL_HEAD } from "../apigateway/TabParts";
import { Pill } from "../athena/parts";
import { ServiceIcon } from "../bits";
import { JsonText } from "../Coloured";
import { PastDays } from "../DaysPicker";
import { Sparkline } from "../lambda/OverviewCharts";
import { CRUMBS, GHOST, HEAD, OV, OV_ENTER, PAGETITLE } from "../look";
import { Trouble } from "../nim/Said";
import { Counted, Fixes, STRIP, Stat, VerdictPanel, whole } from "../overview/Parts";
import { RegionTag } from "../RegionPicker";
import { Waiting } from "../scenes/Scene";
import { WatchPageButton } from "../watch/WatchButton";
import { ThingFlow } from "./FlowMap";
import { LiveQueue } from "./LiveQueue";
import { Controls, LetThemIn, Notes, useMessagingActions, useRegionRead } from "./parts";
import { SidesChart } from "./SidesChart";
import { type LiveQueueState, useLiveQueue } from "./useLiveQueue";

const JSON_INDENT = 2;
const CODE = [
  "tw:m-0 tw:py-2.5 tw:px-3 tw:rounded-lg tw:bg-paper tw:border tw:border-line tw:font-mono tw:text-[.76rem]",
  "tw:leading-[1.55] tw:whitespace-pre-wrap tw:[overflow-wrap:anywhere] tw:max-h-[320px] tw:overflow-auto",
].join(" ");
const NEIGHBOUR = "aa-mx-neighbour tw:py-3 tw:[&+&]:border-t tw:[&+&]:border-line tw:first:pt-0 tw:last:pb-0";
const NEIGHBOUR_FACTS = [
  "tw:grid tw:grid-cols-[130px_minmax(0,1fr)] tw:gap-x-3 tw:gap-y-1 tw:mt-2 tw:mb-0 tw:text-[.82rem]",
  "tw:[&_dt]:text-muted tw:[&_dd]:m-0 tw:[&_dd]:[overflow-wrap:anywhere]",
].join(" ");
const COMMANDS: Record<string, string> = { queue: "queue_info", topic: "topic_info", rule: "rule_info" };

function numberWords(value: number, unit: StripNumber["unit"]): string {
  if (unit === "seconds") return durationWords(value);
  return unit === "money" ? monthlyMoney(value) : whole(value);
}

function StripStat({ number }: { number: StripNumber }) {
  const { value, unit } = number;
  return (
    <Stat label={number.label} tone={number.tone}>
      <dd>
        {value === null ? "—" : null}
        {value !== null && unit === "count" ? <Counted value={value} format={whole} /> : null}
        {value !== null && unit !== "count" ? numberWords(value, unit) : null}
        <small>{number.note}</small>
      </dd>
      {number.daily.length > 1 ? <Sparkline values={number.daily} /> : null}
    </Stat>
  );
}

/** The strip, its messages waiting kept as the live panel's while it follows, so the page never says two counts. */
function Strip({ story, sample }: { story: ThingStory; sample: QueueSample | null }) {
  return (
    <dl class={`${STRIP} ${OV_ENTER}`} style={{ "--aa-step": 1 }}>
      {liveStrip(story.strip, sample).map((number) => (
        <StripStat key={number.label} number={number} />
      ))}
    </dl>
  );
}

function Source({ label, source }: { label: string; source: Record<string, unknown> }) {
  return (
    <details class="tw:mt-2">
      <summary class="tw:cursor-pointer tw:text-muted tw:text-[.8rem]">{label}</summary>
      <pre class={`${CODE} tw:mt-2`}>
        <JsonText text={JSON.stringify(source, null, JSON_INDENT)} />
      </pre>
    </details>
  );
}

function NeighbourRow({ neighbour }: { neighbour: Neighbour }) {
  const href = openingRoute(neighbour.opens);
  return (
    <li class={NEIGHBOUR}>
      <div class="tw:flex tw:flex-wrap tw:items-center tw:gap-2">
        {href ? (
          <a class="tw:font-mono tw:text-[.86rem] tw:font-semibold" href={href}>
            {neighbour.name}
          </a>
        ) : (
          <b class="tw:font-mono tw:text-[.86rem] tw:font-semibold tw:[overflow-wrap:anywhere]">{neighbour.name}</b>
        )}
        <span class="tw:text-muted tw:text-[.78rem]">{neighbour.kind}</span>
        <span class="tw:ml-auto" />
        {neighbour.status ? <Pill label={neighbour.status} tone={neighbour.tone} /> : null}
      </div>
      <dl class={NEIGHBOUR_FACTS}>
        {neighbour.facts.map(([label, value]) => [<dt key={`${label}?`}>{label}</dt>, <dd key={label}>{value}</dd>])}
      </dl>
      {neighbour.source ? <Source label="Its filter, as written" source={neighbour.source} /> : null}
    </li>
  );
}

function Neighbours(props: { title: string; none: string; neighbours: Neighbour[]; step: number }) {
  const { title, none, neighbours, step } = props;
  return (
    <section class={`${PANEL} aa-mx-neighbours ${OV_ENTER}`} style={{ "--aa-step": step }} aria-label={title}>
      <div class={PANEL_HEAD}>
        <h2>{title}</h2>
        {neighbours.length > 1 ? <span>{neighbours.length}</span> : null}
      </div>
      {neighbours.length ? (
        <ul class="tw:m-0 tw:p-0 tw:list-none">
          {neighbours.map((each, index) => (
            <NeighbourRow key={`${each.name} ${index}`} neighbour={each} />
          ))}
        </ul>
      ) : (
        <p class="tw:m-0 tw:text-muted tw:text-[.84rem]">{none}</p>
      )}
    </section>
  );
}

const NO_SENDERS =
  "No topic or rule here sends to it. What does is code of your own, or another account: SQS doesn't record who sent a message.";
const NO_READERS =
  "No Lambda function reads it. If something else does (a server, a container), its polls count under Handled.";

/** What's on either side: a queue's senders and readers, a topic's subscribers, a rule's targets. */
function Sides({ page }: { page: Page }) {
  const { before, after, kind_words: words } = page.story;
  if (page.kind === "topic")
    return <Neighbours title="What it delivers to" none="It has no subscriptions." neighbours={after} step={5} />;
  if (page.kind === "rule")
    return <Neighbours title="What it sends to" none="It has no targets." neighbours={after} step={5} />;
  const isCatcher = words.includes("dead-letter");
  return (
    <>
      <Neighbours
        title={isCatcher ? "Whose failures it catches" : "What sends to it"}
        none={NO_SENDERS}
        neighbours={before}
        step={5}
      />
      {isCatcher && !after.length ? null : (
        <Neighbours title="What reads it" none={NO_READERS} neighbours={after} step={6} />
      )}
    </>
  );
}

function Settings({ settings, source }: { settings: Setting[]; source: ThingStory["source"] }) {
  return (
    <section class={`${PANEL} aa-mx-settings ${OV_ENTER}`} style={{ "--aa-step": 7 }} aria-label="How it's set up">
      <div class={PANEL_HEAD}>
        <h2>How it's set up</h2>
      </div>
      <dl class="tw:m-0">
        {settings.map((setting) => (
          <div key={setting.name} class="tw:py-2 tw:[&+&]:border-t tw:[&+&]:border-line tw:first:pt-0">
            <dt class="tw:text-muted tw:text-[.78rem]">{setting.name}</dt>
            <dd class="tw:m-0 tw:text-[.86rem] tw:font-medium tw:[overflow-wrap:anywhere]">{setting.value}</dd>
            {setting.meaning ? <dd class="tw:m-0 tw:text-muted tw:text-[.78rem]">{setting.meaning}</dd> : null}
          </div>
        ))}
      </dl>
      {source ? <Source label="Its pattern, as written" source={source} /> : null}
    </section>
  );
}

function Body({ page, live, offered }: { page: Page; live: LiveQueueState; offered: Set<string> }) {
  const { story } = page;
  return (
    <>
      <VerdictPanel
        verdict={story.verdict}
        asks={asksOf(page.answers)}
        findings={page.findings}
        links={thingLinks(page)}
      />
      <Strip story={story} sample={live.sample} />
      {page.kind === "queue" ? <LiveQueue key={page.name} live={live} days={page} /> : null}
      <Notes notes={page.notes} />
      <ThingFlow map={page.map} days={page} />
      <LetThemIn letIns={page.let_in} />
      <div class="aa-ov-columns tw:grid tw:grid-cols-[minmax(0,1fr)_340px] tw:gap-5 tw:items-start tw:mt-1">
        <div class="tw:flex tw:flex-col tw:gap-4.5 tw:min-w-0">
          <Fixes
            findings={page.findings}
            passing={story.passing}
            empty={`Nothing to fix in this ${page.kind}.`}
            pageFor={(action) => messagingPlaceOfCall(action, page)}
            labelFor={messagingLabelFor}
            offered={offered}
          />
          <Sides page={page} />
        </div>
        <div class="tw:flex tw:flex-col tw:gap-3.5 tw:min-w-0">
          <SidesChart story={story} />
          <Settings settings={story.settings} source={story.source} />
        </div>
      </div>
    </>
  );
}

function cellCall(page: Page): string {
  const slash = page.kind === "rule" ? page.name.lastIndexOf("/") : -1;
  if (slash < 0) return `ui.${COMMANDS[page.kind]}('${page.name}')`;
  return `ui.rule_info('${page.name.slice(slash + 1)}', bus='${page.name.slice(0, slash)}')`;
}

function Head({ service, route, page, days }: { service: Service; route: Route; page: Page | null; days: DayWindow }) {
  const tab = messagingTabOf(tabOfKind(page?.kind ?? route.command.slice(1)));
  return (
    <div class={`${HEAD} aa-pagehead`}>
      <p class={CRUMBS}>
        <a href="#/">Services</a>
        {" › "}
        <a href={messagingPage(undefined, days)}>{service.title}</a>
        {" › "}
        <a href={messagingPage(tab.key, days)}>{tab.label}</a>
      </p>
      <h1 class={PAGETITLE}>
        <ServiceIcon service={service} />
        {page?.name ?? route.name}
        {page ? <RegionTag code={page.region} /> : null}
        <WatchPageButton route={route} />
        {page ? (
          <button
            class={GHOST}
            type="button"
            title="Copy the call that shows this in a notebook cell"
            onClick={() => copyText(cellCall(page))}
          >
            Copy as cell
          </button>
        ) : null}
        <a
          class={`${GHOST} tw:no-underline tw:-ml-1! tw:leading-[inherit]`}
          href={messagingPage(tab.key, days)}
        >{`All ${tab.label.toLowerCase()}`}</a>
      </h1>
    </div>
  );
}

/** The page of the queue, topic or rule `route` names; one found by name alone moves to its kind's address. */
export function ThingPage({ service, route }: { service: Service; route: Route }) {
  const kind = route.command.slice(1);
  const days = daysOf(route.args);
  const asked = new URLSearchParams({ kind, name: route.name, ...dayQuery(days) });
  const base = `api/${MESSAGING}/thing?${asked}`;
  const read = useRegionRead<Page>(base);
  const page = read.data;
  const live = useLiveQueue(page?.kind === "queue" ? page.name : "");
  const actions = useMessagingActions(service, days);
  useEffect(() => {
    if (page && kind === ANY_KIND) location.replace(thingPage(page.kind, page.name, days));
  }, [page, kind, days]);
  return (
    <ActionsContext.Provider value={actions}>
      <Head service={service} route={route} page={page} days={days} />
      <div class={`${OV} aa-mx aa-mx-thing`}>
        <Controls
          about={page ? `${page.story.kind_words} · ${page.story.about}` : ""}
          readAt={page?.read_at ?? ""}
          reading={read.reading}
          onRead={read.onRead}
          days={days}
          hrefFor={(args) => pageRoute(MESSAGING, kind, route.name, args)}
        />
        <PastDays days={days} now="What's waiting, and its settings," />
        {read.error ? <Trouble>{`Couldn't open ${route.name}: ${read.error}`}</Trouble> : null}
        {!page && read.reading ? (
          <Waiting service="messaging">Reading what sends to it, what reads it and their numbers…</Waiting>
        ) : null}
        {page ? <Body key={page.read_at} page={page} live={live} offered={actions.offered} /> : null}
      </div>
    </ActionsContext.Provider>
  );
}
