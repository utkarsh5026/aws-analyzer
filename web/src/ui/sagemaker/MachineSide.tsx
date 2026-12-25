/**
 * The machine page's side column, what it has at a glance: what fills the disk (one bar of its biggest folders, the
 * caches and trash in amber, what's elsewhere on the disk, and what's free), the caches and trash that are safe to
 * clear with the command for each and what clearing them frees, what the machine costs (since it started, ticking up,
 * an hour, its storage, a month if never stopped, idle shutdown), the Python it runs and the notebook's settings.
 */

import { Fragment } from "preact";
import type { MachineCost, MachineDisk, MachinePython } from "../../api/sagemaker";
import { CopyButton } from "../../blocks/actions";
import { humanSize } from "../../lib/progress";
import { DISK_TAB, ENVS_TAB, sagemakerPage } from "../../lib/sagemakerPage";
import { clearableTotal, freeAfterClearing, partColours } from "../../lib/thisMachine";
import { CodeText } from "../Coloured";
import { OV_ENTER, OV_PANEL, OV_PANEL_HEAD, QUIET } from "../look";
import { Counted, GROW_RIGHT } from "../overview/Parts";

const PERCENT = 100;
const BAR_DELAY = 0.2;
const BAR_STEP = 0.08;

const FACTS = [
  "aa-mx-facts tw:grid tw:grid-cols-[auto_1fr] tw:gap-x-3.5 tw:gap-y-1.5 tw:m-0 tw:text-[.82rem]",
  "tw:[&_dt]:text-muted tw:[&_dd]:m-0 tw:[&_dd]:text-right tw:[&_dd]:[font-variant-numeric:tabular-nums]",
  "tw:[&_code]:font-mono tw:[&_code]:text-[.76rem]",
].join(" ");
const DISK_BAR = "aa-mx-diskbar tw:flex tw:h-3.5 tw:rounded tw:overflow-hidden tw:bg-paper-2 tw:mt-1 tw:mb-3";
const DISK_ROW = [
  "aa-mx-drow tw:grid tw:grid-cols-[10px_minmax(0,1fr)_auto] tw:gap-2.25 tw:items-center tw:text-[.82rem]",
  "tw:[&_b]:font-medium tw:[&_b]:[font-variant-numeric:tabular-nums]",
].join(" ");
const SEPARATOR = "tw:h-px tw:bg-line tw:my-3.5";
const CLEAR_ROW = [
  "aa-mx-clear tw:grid tw:grid-cols-[1fr_auto] tw:gap-x-2.5 tw:gap-y-1 tw:items-baseline tw:text-[.82rem]",
  "tw:py-1.5 tw:[&+&]:border-t tw:[&+&]:border-line",
].join(" ");
const COMMAND = [
  "aa-mx-cmd tw:col-span-2 tw:flex tw:items-center tw:gap-2 tw:font-mono tw:text-[.72rem] tw:text-muted",
  "tw:[&_code]:min-w-0 tw:[&_code]:flex-1 tw:[&_code]:overflow-hidden tw:[&_code]:text-ellipsis",
  "tw:[&_code]:whitespace-nowrap",
].join(" ");
const TOTAL = [
  "aa-mx-total tw:flex tw:justify-between tw:text-[.82rem] tw:pt-2 tw:mt-1",
  "tw:[border-top:1px_dashed_var(--line-2)]",
].join(" ");

function partNote(kind: string): string {
  if (kind === "clearable") return "safe to clear";
  if (kind === "elsewhere") return "outside this folder";
  return "";
}

function DiskBar({ disk, colours }: { disk: MachineDisk; colours: string[] }) {
  return (
    <div class={DISK_BAR} role="img" aria-label={`${humanSize(disk.used)} used of ${humanSize(disk.total)}`}>
      {disk.parts.map((part, index) =>
        part.kind === "free" ? null : (
          <i
            key={part.name}
            class={`tw:block tw:h-full tw:border-r-2 tw:border-surface ${GROW_RIGHT}`}
            style={{
              width: `${(part.size / Math.max(disk.total, 1)) * PERCENT}%`,
              background: colours[index],
              animationDelay: `${BAR_DELAY + index * BAR_STEP}s`,
            }}
            title={`${part.name}: ${humanSize(part.size)}`}
          />
        ),
      )}
    </div>
  );
}

function DiskParts({ disk }: { disk: MachineDisk }) {
  const colours = partColours(disk.parts);
  return (
    <>
      <DiskBar disk={disk} colours={colours} />
      <div class="tw:flex tw:flex-col tw:gap-1.75">
        {disk.parts.map((part, index) => (
          <div key={part.name} class={DISK_ROW}>
            <i
              class="tw:w-2.5 tw:h-2.5 tw:rounded-[3px]"
              style={{
                background: colours[index],
                border: part.kind === "free" ? "1px solid var(--line-2)" : undefined,
              }}
            />
            <span class="tw:whitespace-nowrap tw:overflow-hidden tw:text-ellipsis">
              {part.name.endsWith("/") ? <code class="tw:font-mono tw:text-[.78rem]">{part.name}</code> : part.name}
              {partNote(part.kind) ? (
                <em class="tw:not-italic tw:text-muted tw:text-[.74rem] tw:ml-1.5">{partNote(part.kind)}</em>
              ) : null}
            </span>
            <b>{humanSize(part.size)}</b>
          </div>
        ))}
      </div>
    </>
  );
}

function Clearable({ disk }: { disk: MachineDisk }) {
  if (!disk.clearable.length) return null;
  const freed = clearableTotal(disk);
  const after = Math.round(freeAfterClearing(disk) * PERCENT);
  return (
    <>
      <div class={SEPARATOR} />
      <div class={`${OV_PANEL_HEAD} tw:mb-1!`}>
        <h2>Safe to clear</h2>
        <span>never deleted for you</span>
      </div>
      {disk.clearable.map((part) => (
        <div key={part.what} class={CLEAR_ROW} title={part.why}>
          <span class="tw:font-medium">{part.what}</span>
          <b class="tw:font-medium tw:[font-variant-numeric:tabular-nums]">{humanSize(part.size)}</b>
          <span class={COMMAND}>
            <code>
              <CodeText text={part.command} />
            </code>
            <CopyButton text={part.command} />
          </span>
        </div>
      ))}
      <div class={TOTAL}>
        <span>Frees</span>
        <b class="tw:font-semibold">{`${humanSize(freed)} → ${after}% free`}</b>
      </div>
    </>
  );
}

/** What fills the disk and what's safe to clear; its id is where the verdict's Free button scrolls. */
export function DiskPanel({ disk }: { disk: MachineDisk | null }) {
  return (
    <section id="aa-mx-disk" class={`${OV_PANEL} ${OV_ENTER} tw:scroll-mt-4`} style={{ "--aa-step": 5 }}>
      <div class={`${OV_PANEL_HEAD} tw:mb-2!`}>
        <h2>What fills the disk</h2>
        <span>{disk ? disk.path : ""}</span>
      </div>
      {disk ? (
        <>
          <DiskParts disk={disk} />
          {disk.truncated ? <p class={QUIET}>The scan stopped at its limit, so folders may be bigger.</p> : null}
          <Clearable disk={disk} />
          <p class="tw:mt-2.5 tw:mb-0 tw:text-[.8rem]">
            <a href={sagemakerPage(DISK_TAB)}>Every folder and the largest files</a>
          </p>
        </>
      ) : (
        <p class={QUIET}>The disk where your files live couldn't be measured.</p>
      )}
    </section>
  );
}

function money(amount: number, digits = 2): string {
  return `$${amount.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
}

function idleWords(cost: MachineCost): string {
  const source = cost.idle_source ? ` (${cost.idle_source})` : "";
  if (cost.idle === "on") return `after ${cost.idle_minutes ?? "?"} min${source}`;
  if (cost.idle === "off") return `off${source}`;
  return "not known";
}

interface CostProps {
  cost: MachineCost;
  spent: number | null;
  region: string;
  storage: string;
}

/** What the machine costs, `spent` the amount so far as it ticks up. */
export function CostPanel({ cost, spent, region, storage }: CostProps) {
  return (
    <section class={`${OV_PANEL} ${OV_ENTER}`} style={{ "--aa-step": 6 }}>
      <div class={OV_PANEL_HEAD}>
        <h2>What it costs</h2>
        <span>{`${region || "us-east-1"} list prices`}</span>
      </div>
      <p class="aa-mx-cost tw:m-0 tw:text-[1.7rem] tw:font-semibold tw:[font-variant-numeric:tabular-nums]">
        {spent === null ? "—" : <Counted value={spent} format={(value) => money(value)} />}
        <small class="tw:ml-1.5 tw:text-[.8rem] tw:font-normal tw:text-muted">
          {cost.rough ? "since it started, roughly" : "since it started"}
        </small>
      </p>
      <div class={SEPARATOR} />
      <dl class={FACTS}>
        <dt>Instance</dt>
        <dd>{cost.hourly === null ? "not known" : `${money(cost.hourly)}/hour`}</dd>
        {cost.storage_month !== null ? (
          <>
            <dt>{`Storage${storage ? `, ${storage}` : ""}`}</dt>
            <dd>{`${money(cost.storage_month)}/month`}</dd>
          </>
        ) : null}
        {cost.month_if_on !== null ? (
          <>
            <dt>If never stopped</dt>
            <dd class="tw:font-semibold">{`${money(cost.month_if_on, 0)}/month`}</dd>
          </>
        ) : null}
        <dt>Idle shutdown</dt>
        <dd class={cost.idle === "off" ? "tw:text-warn" : ""}>{idleWords(cost)}</dd>
      </dl>
    </section>
  );
}

/** The Python this page's server runs, its main packages and how many environments there are. */
export function PythonPanel({ python }: { python: MachinePython }) {
  const environments = python.environments;
  return (
    <section class={`${OV_PANEL} ${OV_ENTER}`} style={{ "--aa-step": 7 }}>
      <div class={OV_PANEL_HEAD}>
        <h2>Python here</h2>
        <span>{`${environments} environment${environments === 1 ? "" : "s"}`}</span>
      </div>
      <dl class={FACTS}>
        <dt>Python</dt>
        <dd>
          <code title={python.executable}>{python.version}</code>
        </dd>
        {Object.entries(python.packages).map(([name, version]) => (
          <Fragment key={name}>
            <dt>{name}</dt>
            <dd>
              <code>{version}</code>
            </dd>
          </Fragment>
        ))}
      </dl>
      <p class="tw:mt-2.5 tw:mb-0 tw:text-[.8rem]">
        <a href={sagemakerPage(ENVS_TAB)}>Every environment and kernel</a>
      </p>
    </section>
  );
}

/** The notebook's settings: its role, internet and root access, lifecycle configuration, domain and the like. */
export function SettingsPanel({ settings }: { settings: [string, string][] }) {
  if (!settings.length) return null;
  return (
    <section class={`${OV_PANEL} ${OV_ENTER}`} style={{ "--aa-step": 8 }}>
      <div class={OV_PANEL_HEAD}>
        <h2>Its settings</h2>
      </div>
      <dl class={`${FACTS} tw:[&_dd]:[overflow-wrap:anywhere]`}>
        {settings.map(([label, value]) => (
          <Fragment key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </Fragment>
        ))}
      </dl>
    </section>
  );
}
