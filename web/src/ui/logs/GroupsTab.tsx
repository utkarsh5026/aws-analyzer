/**
 * The region's log groups (`#/cloudwatch_logs/groups`): what each keeps and for how long, a week of what it was sent,
 * what it costs, and the command that would make it cheaper. Tick some to read their lines together. The groups come
 * first (`step=list`), CloudWatch's numbers after (`step=activity`).
 */

import { ArrowRight, ChevronDown, RotateCw } from "lucide-preact";
import { useEffect, useState } from "preact/hooks";
import type { GroupsPage, ListedGroup } from "../../api/logs";
import { Prose } from "../../blocks/actions";
import { Commands } from "../../blocks/Findings";
import { cliCommands } from "../../blocks/findingParts";
import { readAgo } from "../../lib/ago";
import { countWords } from "../../lib/apiPage";
import { askedDays, type DayWindow, dayLimits, dayQuery, shortDays } from "../../lib/dayWindow";
import { GROUPS_TAB, type GroupOrder, groupLinesPage, keptWords, listedGroups, toggleGroup } from "../../lib/logsPage";
import { asksOf } from "../../lib/nimAnswers";
import { humanSize } from "../../lib/progress";
import { routeFor } from "../../lib/route";
import { money } from "../../lib/s3Plans";
import { DaysPicker, PastDays } from "../DaysPicker";
import { Icon } from "../Icon";
import { FL_SEARCH } from "../listLook";
import { B_NOTE, CHIP, GHOST, OV_ENTER, QUIET, RUN } from "../look";
import { Nothing, Trouble } from "../nim/Said";
import { Counted, STRIP, Stat, VerdictPanel, whole } from "../overview/Parts";
import { Waiting } from "../scenes/Scene";
import { useRead } from "../useRead";

const SHOWN_AT_ONCE = 100;
const COLUMNS =
  "tw:grid tw:grid-cols-[18px_minmax(0,1fr)_100px_90px_130px_84px_18px] tw:gap-3.5 tw:items-center tw:px-3.5";
const TABLE = "aa-lg-table tw:border tw:border-line tw:rounded-xl tw:bg-surface tw:overflow-hidden";
const TOP = `${COLUMNS} tw:py-2 tw:border-b tw:border-b-line tw:bg-paper tw:text-[.78rem] tw:text-muted`;
const SORT = [
  "tw:p-0 tw:border-0 tw:[background:none] tw:[font:inherit] tw:text-muted tw:cursor-pointer tw:hover:text-accent",
  "tw:[&.aa-on]:text-ink tw:[&.aa-on]:font-semibold",
].join(" ");
const ROW = `aa-lg-row ${COLUMNS} tw:py-2.5 tw:text-[.86rem]`;
const NUMBER = "tw:text-right tw:[font-variant-numeric:tabular-nums]";
const NAME = [
  "tw:block tw:font-mono tw:text-[.84rem] tw:font-semibold tw:overflow-hidden tw:text-ellipsis",
  "tw:whitespace-nowrap",
].join(" ");
const OPENER = "tw:p-0 tw:border-0 tw:[background:none] tw:text-muted tw:cursor-pointer tw:in-aria-expanded:rotate-180";
const DASH = "—";
const TREND_HEIGHT = 18;

/** The days the groups' lines can be counted over. */
const DAY_LIMITS = dayLimits("calendar", 7, 90);

function Trend({ days }: { days: number[] }) {
  const most = Math.max(...days, 0);
  if (!most) return null;
  return (
    <span
      class="tw:inline-flex tw:items-end tw:gap-px tw:h-[18px]"
      title={`Lines a day: ${days.map(whole).join(", ")}`}
    >
      {days.map((lines, index) => (
        <i
          key={index}
          class="tw:w-[5px] tw:rounded-[1px] tw:bg-[color-mix(in_srgb,var(--accent)_45%,var(--paper-2))]"
          style={{ height: `${Math.max(1, (lines / most) * TREND_HEIGHT)}px` }}
        />
      ))}
    </span>
  );
}

function GroupFindings({ group }: { group: ListedGroup }) {
  return (
    <div class="aa-lg-findings tw:flex tw:flex-col tw:gap-3 tw:py-3 tw:pl-12 tw:pr-3.5 tw:bg-paper tw:text-[.88rem]">
      {group.findings.map((finding) => (
        <div key={finding.message}>
          <strong class="tw:font-semibold">
            <Prose parts={finding.headline} shortCli />
          </strong>
          {finding.points.map((point, index) => (
            <p key={index} class="tw:my-1 tw:text-muted">
              <Prose parts={point} shortCli />
            </p>
          ))}
          <Commands actions={cliCommands(finding)} />
        </div>
      ))}
    </div>
  );
}

interface GroupRowProps {
  group: ListedGroup;
  isPicked: boolean;
  onPick: () => void;
}

function GroupRow({ group, isPicked, onPick }: GroupRowProps) {
  const [isOpen, setOpen] = useState(false);
  const cost = group.monthly_cost ?? group.storage_cost;
  const isForever = group.retention_days === null;
  return (
    <li class="tw:[&+&]:border-t tw:[&+&]:border-t-line">
      <div class={ROW}>
        <input
          type="checkbox"
          checked={isPicked}
          disabled={!group.is_readable}
          aria-label={`Read ${group.name}`}
          title={group.is_readable ? "Read its lines with others" : "Its class can't be searched here"}
          onChange={onPick}
        />
        <span class="tw:min-w-0">
          {group.is_readable ? (
            <a class={NAME} href={groupLinesPage([group.name])} title={group.name}>
              {group.name}
            </a>
          ) : (
            <span class={NAME}>{group.name}</span>
          )}
          <span class="tw:text-muted tw:text-[.78rem]">{group.kind_label}</span>
        </span>
        <span class={isForever ? "tw:text-warn" : ""}>{keptWords(group.retention_days)}</span>
        <span class={NUMBER}>{humanSize(group.stored_bytes)}</span>
        <span class="tw:flex tw:items-center tw:justify-end tw:gap-2">
          <Trend days={group.trend} />
          <span class={NUMBER}>{group.lines === null ? DASH : countWords(group.lines)}</span>
        </span>
        <span class={NUMBER}>{money(cost)}</span>
        {group.findings.length ? (
          <button
            type="button"
            class={OPENER}
            aria-expanded={isOpen}
            aria-label={`What to do about ${group.name}`}
            onClick={() => setOpen(!isOpen)}
          >
            <Icon of={ChevronDown} alone />
          </button>
        ) : null}
      </div>
      {isOpen ? <GroupFindings group={group} /> : null}
    </li>
  );
}

function Strip({ page }: { page: GroupsPage }) {
  const stored = page.groups.reduce((sum, group) => sum + group.stored_bytes, 0);
  const cost = page.groups.reduce((sum, group) => sum + (group.monthly_cost ?? group.storage_cost), 0);
  const forever = page.groups.filter((group) => group.retention_days === null).length;
  const hasActivity = page.steps.includes("activity");
  return (
    <dl class={`${STRIP} ${OV_ENTER}`} style={{ "--aa-step": 1 }}>
      <Stat label="Log groups">
        <dd>
          <Counted value={page.groups.length} format={whole} />
        </dd>
      </Stat>
      <Stat label="Stored">
        <dd>{humanSize(stored)}</dd>
      </Stat>
      <Stat label="Keep lines for ever" tone={forever ? "warn" : ""}>
        <dd>
          <Counted value={forever} format={whole} />
        </dd>
      </Stat>
      <Stat label={hasActivity ? "Cost, estimated" : "Storage, estimated"}>
        <dd>
          {money(cost)}
          <small>a month</small>
        </dd>
      </Stat>
    </dl>
  );
}

interface TableProps {
  groups: ListedGroup[];
  order: GroupOrder;
  days: DayWindow;
  picked: string[];
  onOrder: (order: GroupOrder) => void;
  onPick: (picked: string[]) => void;
}

function Table({ groups, order, days, picked, onOrder, onPick }: TableProps) {
  const [most, setMost] = useState(SHOWN_AT_ONCE);
  const sorter = (key: GroupOrder, label: string, place = "") => (
    <button
      type="button"
      class={`${SORT} ${place}${order === key ? " aa-on" : ""}`}
      aria-pressed={order === key}
      onClick={() => onOrder(key)}
    >
      {label}
    </button>
  );
  return (
    <>
      <div class={TABLE}>
        <div class={TOP}>
          <span />
          {sorter("name", "Log group", "tw:text-left")}
          <span>Keeps lines</span>
          {sorter("stored", "Stored", "tw:text-right")}
          {sorter("lines", `Lines · ${shortDays(days)}`, "tw:text-right")}
          {sorter("cost", "A month", "tw:text-right")}
          <span />
        </div>
        <ul class="tw:m-0 tw:p-0 tw:list-none">
          {groups.slice(0, most).map((group) => (
            <GroupRow
              key={group.name}
              group={group}
              isPicked={picked.includes(group.name)}
              onPick={() => onPick(toggleGroup(picked, group.name))}
            />
          ))}
        </ul>
      </div>
      {groups.length > most ? (
        <button type="button" class={GHOST} onClick={() => setMost(most + SHOWN_AT_ONCE)}>
          {`Show more (${whole(groups.length - most)} left)`}
        </button>
      ) : null}
    </>
  );
}

function PickedBar({ picked, onClear }: { picked: string[]; onClear: () => void }) {
  if (!picked.length) return null;
  return (
    <div class="aa-lg-picked tw:sticky tw:bottom-3 tw:flex tw:items-center tw:gap-3 tw:py-2.5 tw:px-3.5 tw:rounded-xl tw:border tw:border-accent tw:bg-surface">
      <a class={`${RUN} tw:no-underline`} href={groupLinesPage(picked)}>
        {`Read ${picked.length === 1 ? "its lines" : `the lines of ${picked.length} together`}`}
        <Icon of={ArrowRight} />
      </a>
      <button type="button" class={GHOST} onClick={onClear}>
        Untick them
      </button>
    </div>
  );
}

function Listing({ page }: { page: GroupsPage }) {
  const [words, setWords] = useState("");
  const [kind, setKind] = useState("");
  const [order, setOrder] = useState<GroupOrder>("cost");
  const [picked, setPicked] = useState<string[]>([]);
  const groups = listedGroups(page.groups, { words, kind, order });
  if (!page.groups.length) return <Nothing>This region has no log groups yet.</Nothing>;
  return (
    <>
      <div class={FL_SEARCH}>
        <input
          type="search"
          value={words}
          placeholder="Find a log group by its name"
          aria-label="Find a log group"
          onInput={(event) => setWords(event.currentTarget.value)}
        />
        {page.kinds.map((each) => (
          <button
            key={each.key}
            type="button"
            class={`${CHIP}${kind === each.key ? " aa-on" : ""}`}
            aria-pressed={kind === each.key}
            onClick={() => setKind(kind === each.key ? "" : each.key)}
          >
            {`${each.label} ${each.count}`}
          </button>
        ))}
      </div>
      {groups.length ? (
        <Table groups={groups} order={order} days={page} picked={picked} onOrder={setOrder} onPick={setPicked} />
      ) : (
        <Nothing>No log group matches.</Nothing>
      )}
      <PickedBar picked={picked} onClear={() => setPicked([])} />
    </>
  );
}

function readingWords(isListed: boolean): string {
  return isListed ? "Reading CloudWatch's numbers…" : "Listing the log groups…";
}

/** When it was read, and what CloudWatch bills for the numbers. */
function readWords(page: GroupsPage): string {
  const read = `Read ${readAgo(page.read_at)}`;
  return page.metrics_read ? `${read}, ${whole(page.metrics_read)} metrics for about ${money(page.read_cost)}` : read;
}

interface GroupsTabProps {
  args: Record<string, string>;
  onRegion: (region: string) => void;
}

export function GroupsTab({ args, onRegion }: GroupsTabProps) {
  const days = askedDays(args, DAY_LIMITS);
  const window = new URLSearchParams(dayQuery(days)).toString();
  const [readings, setReadings] = useState(0);
  const again = readings ? `&refresh=true&n=${readings}` : "";
  const list = useRead<GroupsPage>(`api/cloudwatch_logs/groups?step=list&${window}${again}`);
  const activity = useRead<GroupsPage>(
    list.data ? `api/cloudwatch_logs/groups?step=activity&${window}${readings ? `&n=${readings}` : ""}` : null,
  );
  const page = activity.data ?? list.data;
  const error = list.error || activity.error;
  const isReading = list.reading || activity.reading;
  useEffect(() => {
    if (page) onRegion(page.region);
  }, [page]);
  return (
    <>
      <div class="tw:flex tw:items-center tw:gap-3">
        <DaysPicker
          id="log-group-days"
          days={days}
          limits={DAY_LIMITS}
          hrefFor={(picked) => routeFor("cloudwatch_logs", GROUPS_TAB, picked)}
          disabled={isReading}
        />
        <span class={QUIET} role="status">
          {isReading ? readingWords(Boolean(list.data)) : ""}
        </span>
        <span class="tw:ml-auto" />
        {page && !isReading ? <span class={QUIET}>{readWords(page)}</span> : null}
        <button type="button" class={GHOST} disabled={isReading} onClick={() => setReadings(readings + 1)}>
          <Icon of={RotateCw} />
          Read again
        </button>
      </div>
      <PastDays days={days} now="What they store and how long they keep it" />
      {error ? <Trouble>{`Couldn't read the log groups: ${error}`}</Trouble> : null}
      {!page && isReading ? <Waiting service="cloudwatch_logs">Listing the region's log groups…</Waiting> : null}
      {page ? (
        <>
          <VerdictPanel verdict={page.verdict} asks={asksOf(page.answers)} links={[]} />
          {page.notes.map((note, index) => (
            <p key={index} class={`${B_NOTE} aa-b-${note.level}`}>
              <Prose parts={note.parts} />
            </p>
          ))}
          <Strip page={page} />
          <Listing page={page} />
        </>
      ) : null}
    </>
  );
}
