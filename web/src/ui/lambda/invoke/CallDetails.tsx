/**
 * What one answered call comes down to, under the monitor: its verdict, a strip of numbers, where its time went, the
 * fixes and the checks it passed, and the call's facts with the AWS CLI command that makes it.
 */

import type { InvokePage } from "../../../api/invoke";
import { CopyButton } from "../../../blocks/actions";
import { byteWords, shareOf, shortRequest, timeSplit } from "../../../lib/invoke";
import { actionLabel } from "../../../lib/overview";
import { ERRORS_TAB, functionPage, LOGS_TAB, pageForAction } from "../../../lib/pages";
import { dollars } from "../../../lib/performance";
import { runTime } from "../../../lib/runs";
import { CodeText } from "../../Coloured";
import { OV_ENTER, OV_PANEL, OV_PANEL_HEAD } from "../../look";
import {
  Counted,
  Fixes,
  METER,
  METER_FILL,
  STRIP,
  Stat,
  type VerdictLink,
  VerdictPanel,
  whole,
} from "../../overview/Parts";

const MS_PER_SECOND = 1000;
const PERCENT = 100;
const TIGHT = 0.8;
const SPLIT = "aa-iv-split tw:flex tw:h-3 tw:gap-0.5 tw:my-2.5 tw:rounded-md tw:overflow-hidden";
const SPLIT_PART = [
  "aa-iv-part tw:h-full tw:min-w-[3px] tw:[transform-origin:left]",
  "tw:motion-safe:[animation:aa-grow-right_.9s_cubic-bezier(.2,.7,.2,1)_both]",
  "tw:[&.aa-iv-trip]:bg-line-2 tw:[&.aa-iv-start]:[background:color-mix(in_srgb,var(--accent)_45%,var(--line-2))]",
  "tw:[&.aa-iv-handler]:bg-accent tw:[.aa-tone-bad_&.aa-iv-handler]:bg-bad",
].join(" ");
const SPLIT_KEYS = "aa-iv-keys tw:flex tw:flex-wrap tw:gap-x-4 tw:gap-y-1 tw:m-0 tw:p-0 tw:list-none tw:text-[.8rem]";
const SIDE = `aa-iv-side tw:flex tw:flex-col tw:gap-3.5 tw:sticky tw:top-3 ${OV_ENTER}`;
const FACTS = [
  "aa-iv-facts tw:grid tw:grid-cols-[auto_minmax(0,1fr)] tw:gap-x-3 tw:gap-y-1 tw:m-0 tw:text-[.82rem]",
  "tw:[&_dt]:text-muted tw:[&_dd]:m-0 tw:[&_dd]:[overflow-wrap:anywhere] tw:[&_dd]:font-mono tw:[&_dd]:text-[.78rem]",
].join(" ");
const COMMAND = [
  "aa-iv-command tw:my-2 tw:mx-0 tw:py-2 tw:px-2.5 tw:rounded-lg tw:bg-paper tw:border tw:border-line",
  "tw:[font:.74rem/1.5_var(--mono)] tw:whitespace-pre-wrap tw:[overflow-wrap:anywhere]",
].join(" ");

function Strip({ page }: { page: InvokePage }) {
  const timeShare = shareOf(page.duration_ms, page.timeout_s * MS_PER_SECOND);
  const memoryShare = shareOf(page.max_memory_mb, page.memory_mb);
  const timeTone = timeShare !== null && timeShare >= TIGHT ? "warn" : "";
  const memoryTone = memoryShare !== null && memoryShare >= TIGHT ? "warn" : "";
  const ms = (value: number) => runTime(value);
  return (
    <dl class={`${STRIP} ${OV_ENTER}`} style={{ "--aa-step": 1 }}>
      <Stat label="Outcome" tone={page.ok ? "" : "bad"}>
        <dd>{page.ok ? (page.status_code ? String(page.status_code) : "OK") : page.function_error || "Failed"}</dd>
      </Stat>
      <Stat label="Run time" tone={timeTone}>
        <dd>
          {page.duration_ms === null ? "—" : <Counted value={page.duration_ms} format={ms} />}
          {page.billed_ms !== null ? <small>{`billed ${runTime(page.billed_ms)}`}</small> : null}
        </dd>
        {timeShare !== null ? (
          <div class={`${METER}${timeTone ? ` aa-tone-${timeTone}` : ""}`}>
            <span class={METER_FILL} style={{ width: `${Math.max(1, timeShare * PERCENT)}%` }} />
          </div>
        ) : null}
      </Stat>
      <Stat label="Start-up">
        <dd>
          {page.init_ms === null ? "warm" : <Counted value={page.init_ms} format={ms} />}
          {page.init_ms !== null ? <small>cold</small> : null}
        </dd>
      </Stat>
      <Stat label="Memory" tone={memoryTone}>
        <dd>
          {page.max_memory_mb === null ? "—" : <Counted value={page.max_memory_mb} format={whole} />}
          <small>{`of ${whole(page.memory_mb)} MB`}</small>
        </dd>
        {memoryShare !== null ? (
          <div class={`${METER}${memoryTone ? ` aa-tone-${memoryTone}` : ""}`}>
            <span class={METER_FILL} style={{ width: `${memoryShare * PERCENT}%` }} />
          </div>
        ) : null}
      </Stat>
      <Stat label="Cost">
        <dd>{page.cost === null ? "—" : page.cost < 0.01 ? `$${page.cost.toFixed(7)}` : dollars(page.cost)}</dd>
      </Stat>
    </dl>
  );
}

/** Where the round trip went, as one bar of its parts: the way there and back, the start-up, the handler. */
function TimeSplit({ page }: { page: InvokePage }) {
  const parts = timeSplit(page);
  if (!parts.length || page.round_trip_s === null) return null;
  const total = parts.reduce((sum, part) => sum + part.ms, 0) || 1;
  const tone = page.ok ? "" : " aa-tone-bad";
  return (
    <section class={`${OV_PANEL} aa-iv-time${tone} ${OV_ENTER}`} style={{ "--aa-step": 2 }}>
      <div class={OV_PANEL_HEAD}>
        <h2>{`Where the ${page.round_trip_s.toFixed(2)} s went`}</h2>
        <span>from sending it to its answer</span>
      </div>
      <div class={SPLIT} role="img" aria-label={parts.map((part) => `${part.label} ${runTime(part.ms)}`).join(", ")}>
        {parts.map((part, index) => (
          <span
            key={part.key}
            class={`${SPLIT_PART} aa-iv-${part.key}`}
            style={{ width: `${(part.ms / total) * PERCENT}%`, animationDelay: `${index * 0.15}s` }}
          />
        ))}
      </div>
      <ul class={SPLIT_KEYS}>
        {parts.map((part) => (
          <li key={part.key}>
            <span
              class={`${SPLIT_PART} aa-iv-${part.key} tw:inline-block tw:w-2.5! tw:h-2.5! tw:rounded-xs tw:mr-1.5`}
            />
            {`${part.label} `}
            <strong>{runTime(part.ms)}</strong>
          </li>
        ))}
      </ul>
    </section>
  );
}

function CallFacts({ page }: { page: InvokePage }) {
  return (
    <section class={`${OV_PANEL} aa-iv-call`}>
      <div class={OV_PANEL_HEAD}>
        <h2>This call</h2>
      </div>
      <dl class={FACTS}>
        <dt>Ran</dt>
        <dd>{page.version === page.qualifier ? page.version : `${page.qualifier} → ${page.version}`}</dd>
        {page.request_id ? (
          <>
            <dt>Request</dt>
            <dd title={page.request_id}>{page.request_id}</dd>
          </>
        ) : null}
        <dt>Event</dt>
        <dd>{byteWords(page.event_bytes)}</dd>
        {page.trace ? (
          <>
            <dt>Trace</dt>
            <dd>{Object.values(page.trace)[0]}</dd>
          </>
        ) : null}
      </dl>
      <pre class={COMMAND}>
        <CodeText text={page.command} />
      </pre>
      <CopyButton text={page.command} label="Copy the command" />
    </section>
  );
}

function verdictLinks(name: string, page: InvokePage): VerdictLink[] {
  if (page.dry_run || !page.request_id) return [];
  const logs = functionPage(name, LOGS_TAB, { request: page.request_id });
  const links: VerdictLink[] = [
    { label: `Run ${shortRequest(page.request_id)} in Logs`, href: logs, isPrimary: !page.ok },
  ];
  if (!page.ok) links.push({ label: "Its errors", href: functionPage(name, ERRORS_TAB), isPrimary: false });
  return links;
}

/** The call as `name`'s Invoke tab draws it once it has answered. */
export function CallDetails({ name, page, offered }: { name: string; page: InvokePage; offered: Set<string> }) {
  return (
    <>
      <VerdictPanel
        key={page.request_id || page.verdict.headline}
        verdict={page.verdict}
        findings={page.findings}
        links={verdictLinks(name, page)}
        mood={page.ok ? "cheering" : "flopped"}
      />
      {page.dry_run ? null : (
        <>
          <Strip page={page} />
          <TimeSplit page={page} />
        </>
      )}
      <div class="aa-iv-columns tw:grid tw:grid-cols-[minmax(0,1fr)_340px] tw:gap-5 tw:items-start">
        <Fixes
          findings={page.findings}
          passing={page.passing}
          empty="Nothing to fix in this call."
          pageFor={(action) => pageForAction(name, action)}
          labelFor={(action) => actionLabel(name, action)}
          offered={offered}
        />
        <aside class={SIDE} style={{ "--aa-step": 4 }}>
          <CallFacts page={page} />
        </aside>
      </div>
    </>
  );
}
