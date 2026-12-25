/**
 * The What it can do tab: what the role uses of what it may, in a sentence, then a line per service: how much it may do
 * there, on which things (each opening its page when the app has one), by which policy and when it last did. A line
 * opens to its actions and conditions as written. Under them, what to take away.
 */

import { ChevronDown } from "lucide-preact";
import { useState } from "preact/hooks";
import type { RolePage, RoleUsage, ServiceReach } from "../../api/iam";
import { changedAgo } from "../../lib/ago";
import { EVERY_SERVICE, isUnlimited, isUnused, TRACK_DAYS, trackPlace, usedWords, useOf } from "../../lib/iam";
import { arnPage, type Home } from "../../lib/links";
import { catalog } from "../../state";
import { Icon } from "../Icon";
import { OV_ENTER, OV_PANEL, OV_PANEL_HEAD, QUIET, SEG, SHEEN } from "../look";
import { SmallTrouble } from "../nim/Said";
import { Fixes, VerdictPanel } from "../overview/Parts";
import { Waiting } from "../scenes/Scene";
import type { Read } from "../useRead";
import { LevelSteps, ServiceMark } from "./marks";

const LINE_GRID = "tw:grid tw:grid-cols-[minmax(0,14em)_8.5em_minmax(0,1fr)_17em_16px] tw:gap-5 tw:items-center";
const LINE = [
  `aa-iam-reach-face ${LINE_GRID} tw:w-full tw:py-2.5 tw:px-4.5 tw:border-0 tw:bg-transparent tw:text-left tw:text-ink`,
  "tw:font-sans tw:text-[.88rem] tw:cursor-pointer tw:hover:bg-paper",
].join(" ");
const HEADER = `aa-iam-reach-head ${LINE_GRID} tw:px-4.5 tw:pb-2 tw:border-b tw:border-b-line tw:text-[.88rem] tw:text-muted tw:[&_>_span]:text-[.78rem]`;
const OPENS = [
  "tw:justify-self-end tw:text-muted tw:motion-safe:[transition:rotate_.25s_ease]",
  "tw:in-aria-expanded:rotate-180",
].join(" ");
const DETAIL = [
  "aa-iam-reach-detail tw:grid tw:grid-cols-[8em_minmax(0,1fr)] tw:gap-x-4 tw:gap-y-2 tw:m-0 tw:pt-1 tw:pb-4 tw:px-4.5",
  "tw:text-[.84rem] tw:[&_dt]:text-muted tw:[&_dd]:m-0 tw:[&_dd]:flex tw:[&_dd]:flex-wrap tw:[&_dd]:gap-1.5",
].join(" ");
const CODE = "tw:text-[.78rem] tw:py-px tw:px-1.5 tw:rounded tw:bg-paper-2 tw:[overflow-wrap:anywhere]";
const MOST_CODES = 40;

const LEVEL_MEANS: Record<string, string> = {
  read: "It can look, and change nothing",
  use: "It can run, send or write to it, and not change how it's set up",
  change: "It can write, change or delete things",
  everything: "Every action the service has",
};
const EVERYTHING = "everything";

type View = "all" | "changes" | "unused";

function Codes({ values, home }: { values: string[]; home?: Home }) {
  const shown = values.slice(0, MOST_CODES);
  return (
    <>
      {shown.map((value) => {
        const href = home ? arnPage(value, home) : null;
        const code = <code class={CODE}>{value}</code>;
        return href ? (
          <a key={value} href={href}>
            {code}
          </a>
        ) : (
          <span key={value}>{code}</span>
        );
      })}
      {values.length > shown.length ? <span class={QUIET}>{`and ${values.length - shown.length} more`}</span> : null}
    </>
  );
}

function Detail({ reach, home }: { reach: ServiceReach; home: Home }) {
  return (
    <dl class={DETAIL}>
      <dt>May do</dt>
      <dd>
        <Codes values={reach.actions} />
      </dd>
      {reach.all_but.length ? (
        <>
          <dt>All but</dt>
          <dd>
            <Codes values={reach.all_but} />
          </dd>
        </>
      ) : null}
      <dt>To</dt>
      <dd>
        <Codes values={reach.resources} home={home} />
      </dd>
      {reach.only.length ? (
        <>
          <dt>Only when</dt>
          <dd>
            <Codes values={reach.only} />
          </dd>
        </>
      ) : null}
      <dt>Given by</dt>
      <dd>{reach.policies.join(", ")}</dd>
    </dl>
  );
}

/** When it last used a service, as a dot on the last 90 days: far to the right is now, no dot is not in that time. */
function LastUse({ reach, usage }: { reach: ServiceReach; usage: Read<RoleUsage> }) {
  if (usage.reading) return <span class={`tw:h-3 tw:rounded tw:bg-paper-2 ${SHEEN}`} />;
  const use = useOf(reach.prefix, usage.data);
  if (!use) return <span />;
  const place = trackPlace(use.last_used);
  return (
    <span class="aa-iam-track tw:grid tw:grid-cols-[minmax(0,1fr)_5.1rem] tw:gap-4 tw:items-center tw:text-[.8rem]">
      <span
        class={`tw:relative tw:h-0 tw:border-0 tw:border-t-2 ${place === null ? "tw:border-dashed tw:border-line-2" : "tw:border-line-2"}`}
      >
        {place === null ? null : (
          <i
            class="tw:absolute tw:-top-1.5 tw:-ml-1.5 tw:w-2.5 tw:h-2.5 tw:rounded-full tw:bg-ok"
            style={{ left: `${place.toFixed(1)}%` }}
          />
        )}
      </span>
      <span class={place === null ? "tw:text-warn" : "tw:text-muted"}>{usedWords(reach.prefix, usage.data)}</span>
    </span>
  );
}

function ReachLine({ reach, usage, home }: { reach: ServiceReach; usage: Read<RoleUsage>; home: Home }) {
  const [isOpen, setOpen] = useState(false);
  const where = reach.where.slice(0, 2).join(", ");
  const more = reach.where.length - 2;
  const isBad = isUnlimited(reach);
  return (
    <li class="aa-iam-reach tw:[&+&]:border-t tw:[&+&]:border-line">
      <button type="button" class={LINE} aria-expanded={isOpen} onClick={() => setOpen(!isOpen)}>
        <span class="tw:flex tw:items-center tw:gap-2.5 tw:min-w-0">
          <ServiceMark prefix={reach.prefix} size={24} />
          <span class="tw:font-medium tw:truncate">{reach.title}</span>
        </span>
        <span title={LEVEL_MEANS[reach.level]}>
          <span class={`tw:block tw:mb-1 tw:text-[.84rem] ${isBad ? "tw:text-bad tw:font-semibold" : ""}`}>
            {reach.level}
          </span>
          <LevelSteps level={reach.level} isBad={isBad} />
        </span>
        <span class="tw:truncate tw:text-[.84rem]" title={reach.where.join("\n")}>
          {reach.is_everywhere ? "anything there" : `${where}${more > 0 ? ` and ${more} more` : ""}`}
          {reach.only.length ? <span class="tw:text-muted">{" · with conditions"}</span> : null}
        </span>
        <LastUse reach={reach} usage={usage} />
        <span class={OPENS}>
          <Icon of={ChevronDown} size={15} />
        </span>
      </button>
      {isOpen ? <Detail reach={reach} home={home} /> : null}
    </li>
  );
}

/** What it used in the last 90 days, for a role whose policies name no service: the list its next policy starts from. */
function ReallyUsed({ usage }: { usage: RoleUsage }) {
  return (
    <section class={`${OV_PANEL} aa-iam-used ${OV_ENTER}`} style={{ "--aa-step": 2 }} aria-label="What it really uses">
      <div class={OV_PANEL_HEAD}>
        <h2>What it really uses</h2>
        <span>a policy for these would do</span>
      </div>
      <ul class="tw:flex tw:flex-wrap tw:gap-2 tw:m-0 tw:mt-2 tw:p-0 tw:list-none">
        {usage.used.map((use) => (
          <li
            key={use.prefix}
            class="tw:flex tw:items-center tw:gap-2.5 tw:py-2 tw:pr-3.5 tw:pl-2.5 tw:border tw:border-line-2 tw:rounded-lg tw:bg-paper tw:text-[.86rem]"
          >
            <ServiceMark prefix={use.prefix} size={24} />
            <span class="tw:font-medium">{use.name}</span>
            <span class="tw:text-muted">{changedAgo(use.last_used)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Lines({ page, usage }: { page: RolePage; usage: Read<RoleUsage> }) {
  const [view, setView] = useState<View>("all");
  const home: Home = { region: catalog.value?.region ?? "", account: page.role.arn.split(":")[4] ?? "" };
  const keeps: Record<View, (reach: ServiceReach) => boolean> = {
    all: () => true,
    changes: (reach) => reach.level === "change" || reach.level === EVERYTHING,
    unused: (reach) => isUnused(reach.prefix, usage.data),
  };
  const views: { key: View; label: string }[] = [
    { key: "all", label: "All" },
    { key: "changes", label: "Can change things" },
    { key: "unused", label: "Never used" },
  ];
  const shown = page.reach.filter(keeps[view]);
  return (
    <section
      class={`${OV_PANEL} aa-iam-reaches tw:px-0! ${OV_ENTER}`}
      style={{ "--aa-step": 3 }}
      aria-label="By service"
    >
      <div class={`${OV_PANEL_HEAD} tw:px-4.5 tw:items-center!`}>
        <h2>By service</h2>
        <fieldset class={`${SEG} tw:[&_button]:font-sans`} aria-label="Show">
          {views.map(({ key, label }) => (
            <button
              key={key}
              type="button"
              class={view === key ? "aa-on" : ""}
              aria-pressed={view === key}
              onClick={() => setView(key)}
            >
              {`${label} ${page.reach.filter(keeps[key]).length}`}
            </button>
          ))}
        </fieldset>
      </div>
      <div class={HEADER} aria-hidden="true">
        <span>Service</span>
        <span>May</span>
        <span>On</span>
        <span class="tw:grid tw:grid-cols-[1fr_auto_6.1rem]">
          <span>{`${TRACK_DAYS} days ago`}</span>
          <span>now</span>
        </span>
      </div>
      <ul class="tw:m-0 tw:p-0 tw:list-none">
        {shown.map((reach) => (
          <ReachLine key={reach.prefix} reach={reach} usage={usage} home={home} />
        ))}
      </ul>
      {shown.length ? null : <p class={`${QUIET} tw:px-4.5 tw:mb-0`}>None.</p>}
    </section>
  );
}

function Usage({ usage }: { usage: Read<RoleUsage> }) {
  if (usage.error) return <SmallTrouble class="">{`Couldn't read what it uses: ${usage.error}`}</SmallTrouble>;
  if (!usage.data)
    return <Waiting service="iam">Asking IAM which services it used, which takes it a few seconds…</Waiting>;
  return <VerdictPanel verdict={usage.data} findings={usage.data.findings} links={[]} />;
}

export function PermissionsTab({ page, usage }: { page: RolePage; usage: Read<RoleUsage> }) {
  const isAnything = page.reach.some((reach) => reach.prefix === EVERY_SERVICE);
  return (
    <>
      <Usage usage={usage} />
      {isAnything && usage.data?.used.length ? <ReallyUsed usage={usage.data} /> : null}
      <Lines page={page} usage={usage} />
      {usage.data?.findings.length ? (
        <Fixes
          findings={usage.data.findings}
          passing={[]}
          empty=""
          pageFor={() => null}
          labelFor={() => ""}
          offered={new Set()}
        />
      ) : null}
    </>
  );
}
