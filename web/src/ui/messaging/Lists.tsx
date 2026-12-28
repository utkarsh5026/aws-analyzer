/**
 * The Queues, Topics and Rules tabs: every one in the region as a line, the ones that need a look first, each with
 * how it stands, its numbers and what's on the other side of it, kept by a chip and by what's typed (q= in the address
 * starts it), all in the page. Each tab opens with its own sentence, and a line opens the thing's own page.
 */

import type { ComponentChildren } from "preact";
import { useState } from "preact/hooks";
import type { Listed, ListedQueue, ListedRule, ListedTopic, MessagingPage } from "../../api/messaging";
import { monthlyMoney } from "../../lib/functionList";
import {
  type Chip,
  chipCounts,
  durationWords,
  keptLines,
  lifeUsed,
  lookChips,
  namesWords,
  QUEUE_CHIPS,
  QUEUE_KIND,
  QUEUES_TAB,
  RULE_KIND,
  RULES_TAB,
  TOPIC_KIND,
  TOPICS_TAB,
  thingPage,
} from "../../lib/messagingPage";
import { askable } from "../../lib/onScreen";
import { Chips, LIST, Pill, SearchBox } from "../athena/parts";
import { Sparkline } from "../lambda/OverviewCharts";
import { OV_ENTER } from "../look";
import { Nothing } from "../nim/Said";
import { VerdictPanel, whole } from "../overview/Parts";

const ROW = [
  "aa-mx-line tw:grid tw:gap-3.5 tw:items-center tw:py-2.5 tw:px-3.5 tw:border-t tw:border-line tw:text-ink!",
  "tw:text-[.82rem] tw:no-underline tw:hover:bg-paper",
].join(" ");
const HEAD = [
  "tw:grid tw:gap-3.5 tw:items-center tw:py-2 tw:px-3.5 tw:bg-paper tw:text-muted tw:text-[.7rem] tw:font-semibold",
  " tw:sticky tw:top-0 tw:z-1",
].join(" ");
const QUEUE_COLUMNS = [
  "tw:grid-cols-[minmax(0,1.4fr)_142px_72px_130px_72px_84px_minmax(0,1fr)_minmax(0,.8fr)_72px]",
  "tw:@max-[940px]:grid-cols-[minmax(0,1.4fr)_142px_72px_100px_72px_minmax(0,1fr)_72px]",
  "tw:@max-[940px]:[&>:nth-child(6)]:hidden",
  "tw:@max-[940px]:[&>:nth-child(8)]:hidden",
].join(" ");
const TOPIC_COLUMNS = [
  "tw:grid-cols-[minmax(0,1.2fr)_142px_80px_84px_86px_76px_80px_minmax(0,1.4fr)_72px]",
  "tw:@max-[940px]:grid-cols-[minmax(0,1.2fr)_142px_80px_86px_76px_minmax(0,1.4fr)_72px]",
  "tw:@max-[940px]:[&>:nth-child(4)]:hidden",
  "tw:@max-[940px]:[&>:nth-child(7)]:hidden",
].join(" ");
const RULE_COLUMNS = [
  "tw:grid-cols-[minmax(0,1fr)_142px_minmax(0,1.6fr)_minmax(0,1fr)_72px_84px_72px]",
  "tw:@max-[940px]:grid-cols-[minmax(0,1fr)_142px_minmax(0,1.6fr)_minmax(0,1fr)_72px_72px]",
  "tw:@max-[940px]:[&>:nth-child(6)]:hidden",
].join(" ");
const NUMBER = "tw:text-right tw:[font-variant-numeric:tabular-nums]";
const CUT = "tw:min-w-0 tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap";
const OLD_SHARE = 0.5;
const PERCENT = 100;

type TabProps = { page: MessagingPage; args: Record<string, string> };

interface Column {
  label: string;
  isNumber?: boolean;
}

interface FrameProps<Line extends Listed> {
  tabKey: string;
  page: MessagingPage;
  args: Record<string, string>;
  lines: Line[];
  chips: Chip[];
  search: string;
  /** The grid the head and every line share. */
  grid: string;
  columns: Column[];
  said: (line: Line) => string[];
  draw: (line: Line) => ComponentChildren;
  /** What the empty tab says: what the thing is for. */
  none: string;
}

/** A tab: its sentence, the search and chips, then the lines they keep under their columns' names. */
function ListFrame<Line extends Listed>(props: FrameProps<Line>) {
  const { tabKey, page, args, lines, chips, grid } = props;
  const [chip, setChip] = useState("");
  const [text, setText] = useState(args.q ?? "");
  const kept = keptLines(lines, chip, text, props.said);
  const verdict = page.lists.verdicts[tabKey];
  if (!lines.length) return <Nothing>{`${verdict?.headline ?? "None here"}. ${props.none}`}</Nothing>;
  return (
    <>
      {verdict ? <VerdictPanel verdict={verdict} links={[]} /> : null}
      <div class={`aa-mx-filters tw:flex tw:flex-wrap tw:items-center tw:gap-2 ${OV_ENTER}`} style={{ "--aa-step": 1 }}>
        <SearchBox value={text} label={props.search} onType={setText} />
        <Chips chips={chips} counts={chipCounts(lines, chips)} picked={chip} onPick={setChip} />
      </div>
      {kept.length ? (
        <div class={`aa-mx-list tw:@container ${LIST} ${OV_ENTER}`} style={{ "--aa-step": 2 }}>
          <div class={`${HEAD} ${grid}`}>
            {props.columns.map((column) => (
              <span key={column.label} class={column.isNumber ? "tw:text-right" : ""}>
                {column.label}
              </span>
            ))}
          </div>
          {kept.map(props.draw)}
        </div>
      ) : (
        <Nothing>Nothing matches: clear the search or pick another chip.</Nothing>
      )}
    </>
  );
}

function Name({ name, about }: { name: string; about: string }) {
  return (
    <span class={CUT} title={name}>
      <b class="tw:font-mono tw:font-semibold">{name}</b>
      {about ? <small class="tw:ml-2 tw:text-muted">{about}</small> : null}
    </span>
  );
}

function Names({ names, none = "—" }: { names: string[]; none?: string }) {
  return names.length ? (
    <span class={`${CUT} tw:font-mono tw:text-[.78rem]`} title={names.join("\n")}>
      {namesWords(names)}
    </span>
  ) : (
    <span class="tw:text-muted">{none}</span>
  );
}

function Count({ value, isBad = false }: { value: number | null; isBad?: boolean }) {
  return (
    <span class={`${NUMBER}${isBad && value ? " tw:text-bad tw:font-semibold" : ""}`}>
      {value === null ? "—" : whole(value)}
    </span>
  );
}

function Trend({ values }: { values: number[] }) {
  return (
    <span class="tw:block">
      {values.length > 1 && values.some((value) => value > 0) ? <Sparkline values={values} /> : null}
    </span>
  );
}

/** How old a queue's oldest message is, as words over how much of its keeping time that used. */
function Oldest({ queue }: { queue: ListedQueue }) {
  if (queue.oldest_s === null || !queue.waiting) return <span class="tw:text-muted">—</span>;
  const used = lifeUsed(queue.oldest_s, queue.kept_s);
  return (
    <span title={`Kept ${durationWords(queue.kept_s)}, then deleted`}>
      {durationWords(queue.oldest_s)}
      <i class="tw:block tw:h-1 tw:mt-1 tw:rounded-[2px] tw:bg-paper-2 tw:overflow-hidden" aria-hidden="true">
        <i
          class={`tw:block tw:h-full ${used >= OLD_SHARE ? "tw:bg-bad" : "tw:bg-accent"}`}
          style={{ width: `${Math.max(2, used * PERCENT)}%` }}
        />
      </i>
    </span>
  );
}

function Money({ monthly }: { monthly: number | null }) {
  return <span class={`${NUMBER} tw:text-muted`}>{monthly === null ? "—" : monthlyMoney(monthly)}</span>;
}

/** The Queues tab. */
export function Queues({ page, args }: TabProps) {
  return (
    <ListFrame<ListedQueue>
      tabKey={QUEUES_TAB}
      page={page}
      args={args}
      lines={page.lists.queues}
      chips={QUEUE_CHIPS}
      search="Search a queue, its senders or its readers…"
      grid={QUEUE_COLUMNS}
      columns={[
        { label: "Queue" },
        { label: "How it stands" },
        { label: "Waiting", isNumber: true },
        { label: "Oldest" },
        { label: "Came in", isNumber: true },
        { label: "A day" },
        { label: "Read by" },
        { label: "Fails to" },
        { label: "Cost", isNumber: true },
      ]}
      said={(queue) => [queue.kind, queue.dlq, ...queue.senders, ...queue.readers]}
      none="A queue holds messages until something reads them."
      draw={(queue) => (
        <a
          {...askable("queue", queue.name)}
          key={queue.name}
          class={`${ROW} ${QUEUE_COLUMNS}`}
          href={thingPage(QUEUE_KIND, queue.name, page)}
        >
          <Name name={queue.name} about={queue.kind === "standard" ? "" : queue.kind} />
          <span>
            <Pill label={queue.status} tone={queue.tone} />
          </span>
          <Count value={queue.waiting} />
          <Oldest queue={queue} />
          <Count value={queue.sent} />
          <Trend values={queue.daily} />
          <Names names={queue.readers} none={queue.handled ? "not a Lambda" : "—"} />
          <Names names={queue.dlq ? [queue.dlq] : []} />
          <Money monthly={queue.monthly} />
        </a>
      )}
    />
  );
}

/** The Topics tab. */
export function Topics({ page, args }: TabProps) {
  return (
    <ListFrame<ListedTopic>
      tabKey={TOPICS_TAB}
      page={page}
      args={args}
      lines={page.lists.topics}
      chips={lookChips("All topics")}
      search="Search a topic or what it delivers to…"
      grid={TOPIC_COLUMNS}
      columns={[
        { label: "Topic" },
        { label: "How it stands" },
        { label: "Published", isNumber: true },
        { label: "A day" },
        { label: "Delivered", isNumber: true },
        { label: "Failed", isNumber: true },
        { label: "Filtered", isNumber: true },
        { label: "Delivers to" },
        { label: "Cost", isNumber: true },
      ]}
      said={(topic) => [topic.kind, ...topic.receivers]}
      none="A topic sends each message to everything subscribed to it."
      draw={(topic) => (
        <a
          {...askable("topic", topic.name)}
          key={topic.name}
          class={`${ROW} ${TOPIC_COLUMNS}`}
          href={thingPage(TOPIC_KIND, topic.name, page)}
        >
          <Name name={topic.name} about={topic.kind === "standard" ? "" : topic.kind} />
          <span>
            <Pill label={topic.status} tone={topic.tone} />
          </span>
          <Count value={topic.published} />
          <Trend values={topic.daily} />
          <Count value={topic.delivered} />
          <Count value={topic.failed} isBad />
          <Count value={topic.filtered} />
          <Names names={topic.receivers} none="no one" />
          <Money monthly={topic.monthly} />
        </a>
      )}
    />
  );
}

/** The Rules tab. */
export function Rules({ page, args }: TabProps) {
  return (
    <ListFrame<ListedRule>
      tabKey={RULES_TAB}
      page={page}
      args={args}
      lines={page.lists.rules}
      chips={lookChips("All rules")}
      search="Search a rule, what it matches or where it sends…"
      grid={RULE_COLUMNS}
      columns={[
        { label: "Rule" },
        { label: "How it stands" },
        { label: "Matches" },
        { label: "Sends to" },
        { label: "Matched", isNumber: true },
        { label: "A day" },
        { label: "Failed", isNumber: true },
      ]}
      said={(rule) => [rule.bus, rule.matches, ...rule.receivers]}
      none="A rule sends the events it matches, or a schedule, to its targets."
      draw={(rule) => (
        <a
          {...askable("rule", rule.name)}
          key={rule.name}
          class={`${ROW} ${RULE_COLUMNS}`}
          href={thingPage(RULE_KIND, rule.name, page)}
        >
          <Name name={rule.name} about="" />
          <span>
            <Pill label={rule.status} tone={rule.tone} />
          </span>
          <span class={`${rule.is_schedule ? "tw:font-mono tw:text-[.78rem]" : ""} tw:[overflow-wrap:anywhere]`}>
            {rule.matches}
          </span>
          <Names names={rule.receivers} none="nothing" />
          <Count value={rule.matched} />
          <Trend values={rule.daily} />
          <Count value={rule.failed} isBad />
        </a>
      )}
    />
  );
}
