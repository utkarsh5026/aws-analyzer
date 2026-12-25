/**
 * The Settings tab of a Lambda function's page: every setting the function has, read as a sentence, from the same
 * page as data the Overview reads (GET /api/lambda_functions/functions/<name>, its `settings`, worked out by
 * lambda_functions/analysis/settings.py). It opens with what the function is in one sentence and how many settings are
 * worth changing, then a sticky list of the groups beside the groups themselves: each setting its label, its value in
 * bold, what that means for the function, a dot when a finding is about it with the command that changes it, and a
 * link to the tab that shows more (the VPC row's to the VPC's own page, #/vpc/@vpc/<id>). A function in a VPC has the network check under its Network group (NetworkCheck),
 * read only then; group=network in the address scrolls to it. Environment variable values are never on it, only their
 * names.
 */

import { ArrowRight } from "lucide-preact";
import { useEffect, useState } from "preact/hooks";
import type { FunctionPage, SettingGroup, SettingRow } from "../../api/function";
import { CopyButton, Prose } from "../../blocks/actions";
import { rolePage } from "../../lib/iam";
import { functionPage, LAMBDA } from "../../lib/pages";
import { vpcPage } from "../../lib/vpcPage";
import { CodeText } from "../Coloured";
import { Icon } from "../Icon";
import { OV, OV_ENTER, QUIET } from "../look";
import { Trouble } from "../nim/Said";
import { type VerdictLink, VerdictPanel } from "../overview/Parts";
import { Waiting } from "../scenes/Scene";
import { useRead } from "../useRead";
import { NetworkCheck } from "./NetworkCheck";

const NAV = [
  "aa-st-nav tw:sticky tw:top-16 tw:flex tw:flex-col tw:gap-0.5 tw:text-[.86rem] tw:[&_a]:flex tw:[&_a]:items-center",
  "tw:[&_a]:justify-between tw:[&_a]:gap-2 tw:[&_a]:py-1.5 tw:[&_a]:px-2.5 tw:[&_a]:rounded-[7px]",
  "tw:[&_a]:no-underline tw:[&_a]:text-muted! tw:[&_a:hover]:text-ink! tw:[&_a.aa-on]:text-ink! tw:[&_a.aa-on]:font-medium",
  "tw:[&_a.aa-on]:bg-[color-mix(in_srgb,var(--accent)_12%,var(--surface))]",
].join(" ");
const COUNT = [
  "aa-st-count tw:min-w-[18px] tw:h-[18px] tw:grid tw:place-items-center tw:rounded-full tw:px-1 tw:text-[.7rem]",
  "tw:font-semibold tw:bg-warn-soft tw:text-warn tw:[&.aa-tone-bad]:bg-bad-soft tw:[&.aa-tone-bad]:text-bad",
].join(" ");
const SECTION = [
  "aa-st-group tw:bg-surface tw:border tw:border-line tw:rounded-xl tw:pt-1.5 tw:px-4.5 tw:pb-1",
  "tw:scroll-mt-16 tw:[&_h2]:mt-2.5 tw:[&_h2]:mb-1 tw:[&_h2]:text-[.72rem] tw:[&_h2]:font-semibold",
  "tw:[&_h2]:uppercase tw:[&_h2]:[letter-spacing:.07em] tw:[&_h2]:text-muted tw:[&_dl]:m-0",
].join(" ");
const ROW = [
  "aa-st-row tw:grid tw:grid-cols-[160px_minmax(0,1fr)] tw:gap-4 tw:py-3 tw:border-t tw:border-line",
  "tw:first:border-t-0 tw:[&_dt]:text-[.84rem] tw:[&_dt]:text-muted tw:[&_dt]:flex tw:[&_dt]:gap-2",
  "tw:[&_dt]:items-baseline tw:[&_dd]:m-0 tw:[&_dd]:flex tw:[&_dd]:flex-col tw:[&_dd]:gap-1 tw:[&_dd]:min-w-0",
].join(" ");
const DOT = [
  "aa-st-dot tw:w-[7px] tw:h-[7px] tw:rounded-full tw:flex-none tw:-translate-y-px tw:bg-warn",
  "tw:[.aa-tone-bad_&]:bg-bad",
].join(" ");
const VALUE = "aa-st-value tw:font-semibold tw:text-[.92rem] tw:text-ink tw:[overflow-wrap:anywhere]";
const MEANS = "aa-st-means tw:text-[.85rem] tw:text-muted tw:leading-normal tw:m-0";
const ITEMS = "aa-st-items tw:my-1 tw:pl-4.5 tw:text-[.84rem] tw:text-ink tw:[&_li]:my-0.5 tw:[overflow-wrap:anywhere]";
const CHIPS = "aa-st-chips tw:flex tw:flex-wrap tw:gap-1.5 tw:my-0.5";
const CHIP = [
  "aa-st-chip tw:py-px tw:px-2 tw:rounded-full tw:text-[.76rem] tw:font-mono tw:bg-paper-2 tw:text-muted",
  "tw:[&.aa-marked]:bg-warn-soft tw:[&.aa-marked]:text-warn",
].join(" ");
const METER = "aa-st-meter tw:flex tw:items-center tw:gap-2.5 tw:max-w-[420px] tw:text-[.8rem] tw:text-muted";
const METER_BAR = "tw:relative tw:flex-1 tw:h-1.5 tw:rounded-[3px] tw:bg-paper-2 tw:overflow-hidden";
const METER_FILL = "tw:absolute tw:inset-y-0 tw:left-0 tw:rounded-[3px] tw:bg-accent tw:[&.aa-tone-warn]:bg-warn";
const COMMAND = [
  "aa-st-command tw:flex tw:items-center tw:gap-2 tw:mt-1 tw:py-1 tw:pl-2.5 tw:pr-1 tw:border tw:border-line",
  "tw:rounded-lg tw:bg-paper tw:min-w-0",
].join(" ");
const COMMAND_TEXT = "tw:flex-1 tw:min-w-0 tw:overflow-x-auto tw:whitespace-nowrap tw:font-mono tw:text-[.78rem]";

export const NETWORK_GROUP = "network";
const VPC_ROW = "vpc";
const ROLE_ROW = "role";
const LINK = "aa-st-link tw:font-medium tw:whitespace-nowrap tw:inline-flex tw:items-center tw:gap-1";

interface RowLink {
  href: string;
  label: string;
}

/**
 * Where a setting's link goes: the VPC row to the VPC's own page (its subnets, routes and ways out), the role row to
 * the role's, any other row to the function page's tab that shows more; null when there's nowhere to go.
 */
function rowLink(row: SettingRow, name: string, vpcId: string): RowLink | null {
  if (row.key === VPC_ROW && vpcId) return { href: vpcPage(vpcId), label: "Open the VPC's page" };
  if (row.key === ROLE_ROW && row.is_code) return { href: rolePage(row.value), label: "See what it can do" };
  if (row.tab) return { href: functionPage(name, row.tab), label: row.link };
  return null;
}

function toneOf(rows: SettingRow[]): string {
  if (rows.some((row) => row.tone === "bad")) return "bad";
  return rows.some((row) => row.tone) ? "warn" : "";
}

function groupId(group: SettingGroup): string {
  return `aa-st-${group.key}`;
}

function Value({ row }: { row: SettingRow }) {
  return (
    <span class={VALUE}>
      {row.is_code ? <code class="tw:font-mono tw:text-[.84rem]">{row.value}</code> : row.value}
    </span>
  );
}

function Chips({ row }: { row: SettingRow }) {
  if (!row.chips.length) return null;
  const marked = new Set(row.marked);
  return (
    <span class={CHIPS}>
      {row.chips.map((chip) => (
        <span key={chip} class={`${CHIP}${marked.has(chip) ? " aa-marked" : ""}`}>
          {chip}
        </span>
      ))}
    </span>
  );
}

function Meter({ row }: { row: SettingRow }) {
  if (!row.meter) return null;
  const filled = `${Math.min(100, Math.round(row.meter.share * 100))}%`;
  return (
    <span class={METER}>
      <span class={METER_BAR} role="img" aria-label={`${row.meter.label} used`}>
        <span class={`${METER_FILL}${row.meter.tone ? ` aa-tone-${row.meter.tone}` : ""}`} style={{ width: filled }} />
      </span>
      <b class="tw:font-semibold tw:text-ink tw:whitespace-nowrap">{row.meter.label}</b>
    </span>
  );
}

interface RowProps {
  row: SettingRow;
  name: string;
  vpcId: string;
}

function Row({ row, name, vpcId }: RowProps) {
  const link = rowLink(row, name, vpcId);
  const tone = row.tone ? ` aa-tone-${row.tone}` : "";
  return (
    <div class={`${ROW}${tone}`} data-setting={row.key}>
      <dt>
        {row.tone ? (
          <span class={DOT} role="img" aria-label={row.tone === "bad" ? "Problem" : "Worth changing"} />
        ) : null}
        {row.label}
      </dt>
      <dd>
        {row.chips.length && !row.is_code ? null : <Value row={row} />}
        <Chips row={row} />
        <Meter row={row} />
        {row.items.length ? (
          <ul class={ITEMS}>
            {row.items.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        ) : null}
        {row.means ? (
          <p class={MEANS}>
            <Prose parts={row.means_parts} shortCli />
            {link ? (
              <>
                {" "}
                <a class={LINK} href={link.href}>
                  {link.label}
                  <Icon of={ArrowRight} size={13} />
                </a>
              </>
            ) : null}
          </p>
        ) : null}
        {row.command ? (
          <div class={COMMAND}>
            <code class={COMMAND_TEXT}>
              <CodeText text={row.command} />
            </code>
            <CopyButton text={row.command} />
          </div>
        ) : null}
      </dd>
    </div>
  );
}

/** The group whose section is nearest the top of the window, as the reader scrolls. */
function useShownGroup(groups: SettingGroup[]): string {
  const [shown, setShown] = useState(groups[0]?.key ?? "");
  useEffect(() => {
    const sections = groups
      .map((group) => document.getElementById(groupId(group)))
      .filter((section): section is HTMLElement => section !== null);
    if (!sections.length || typeof IntersectionObserver === "undefined") return;
    const watcher = new IntersectionObserver(
      (entries) => {
        const seen = entries.filter((entry) => entry.isIntersecting);
        const first = seen.sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (first) setShown(first.target.id.replace("aa-st-", ""));
      },
      { rootMargin: "-64px 0px -60% 0px" },
    );
    for (const section of sections) watcher.observe(section);
    return () => watcher.disconnect();
  }, [groups]);
  return shown;
}

function GroupNav({ groups }: { groups: SettingGroup[] }) {
  const shown = useShownGroup(groups);
  return (
    <nav class={`${NAV} ${OV_ENTER}`} style={{ "--aa-step": 1 }} aria-label="Groups of settings">
      {groups.map((group) => {
        const toned = group.rows.filter((row) => row.tone);
        const tone = toneOf(group.rows);
        return (
          <a
            key={group.key}
            href={`#${groupId(group)}`}
            class={group.key === shown ? "aa-on" : ""}
            onClick={(event) => {
              event.preventDefault();
              document.getElementById(groupId(group))?.scrollIntoView({ behavior: "smooth", block: "start" });
            }}
          >
            {group.title}
            {toned.length ? <i class={`${COUNT} aa-tone-${tone} tw:not-italic`}>{toned.length}</i> : null}
          </a>
        );
      })}
    </nav>
  );
}

function verdictLinks(groups: SettingGroup[]): VerdictLink[] {
  const first = groups.find((group) => group.rows.some((row) => row.tone));
  return first ? [{ label: "First to change", href: `#${groupId(first)}`, isPrimary: true }] : [];
}

/** Scrolls to the group the address names (group=network), once the groups are drawn. */
function useGroupAsked(asked: string, groups: SettingGroup[]) {
  useEffect(() => {
    const group = groups.find((each) => each.key === asked);
    if (group) document.getElementById(groupId(group))?.scrollIntoView({ block: "start" });
  }, [asked, groups]);
}

interface BodyProps {
  page: FunctionPage;
  name: string;
  asked: string;
}

function Body({ page, name, asked }: BodyProps) {
  const { verdict, groups } = page.settings;
  useGroupAsked(asked, groups);
  const inVpc = Boolean(page.function.vpc_id);
  return (
    <>
      <VerdictPanel verdict={verdict} links={verdictLinks(groups)} />
      <div class="aa-st-columns tw:grid tw:grid-cols-[190px_minmax(0,1fr)] tw:gap-7 tw:items-start">
        <GroupNav groups={groups} />
        <div class="tw:flex tw:flex-col tw:gap-3.5 tw:min-w-0">
          {groups.map((group, index) => (
            <section
              key={group.key}
              id={groupId(group)}
              class={`${SECTION} ${OV_ENTER}`}
              style={{ "--aa-step": 2 + Math.min(index, 6) }}
            >
              <h2>{group.title}</h2>
              <dl>
                {group.rows.map((row) => (
                  <Row key={row.key} row={row} name={name} vpcId={page.function.vpc_id ?? ""} />
                ))}
              </dl>
              {group.key === NETWORK_GROUP && inVpc ? <NetworkCheck name={name} /> : null}
            </section>
          ))}
          <p class={QUIET}>Environment variable values are never read here, only their names.</p>
        </div>
      </div>
    </>
  );
}

/** The Settings tab of `name`'s page; `args.group` names a group to scroll to. */
export function SettingsTab({ name, args = {} }: { name: string; args?: Record<string, string> }) {
  const read = useRead<FunctionPage>(`api/${LAMBDA}/functions/${encodeURIComponent(name)}`);
  const page = read.data;
  return (
    <div class={`${OV} aa-st`}>
      {read.error ? <Trouble>{`Couldn't read ${name}: ${read.error}`}</Trouble> : null}
      {!page && read.reading ? <Waiting service="lambda_functions">Reading its settings…</Waiting> : null}
      {page?.settings ? <Body page={page} name={name} asked={args.group ?? ""} /> : null}
    </div>
  );
}
