/**
 * The Calls tab of an API's page (GET /api/apigateway/api-tabs/calls/<api>, server/api_tabs.py): every call the
 * stage's access log recorded over the window, newest first. A search box and chips by how calls ended (with a route
 * and a user menu) narrow them, a bar per slice of the window shows when they came, answered, refused and failed, and
 * a click on a bar keeps that slice. A call picked opens beside the list: how long it took against the time limit,
 * where that time went, its trip to the backend and back to replay, why it failed, its IDs, the Lambda run behind it and the command that calls its route again.
 * The window (since=, until=), the chip (status=) and the search (q=) are in the address.
 */

import { ExternalLink, Search, X } from "lucide-preact";
import { useState } from "preact/hooks";
import type { ListedCall, CallsTab as Tab } from "../../api/apiTabs";
import { CopyButton } from "../../blocks/actions";
import { readAgo } from "../../lib/ago";
import { msWords } from "../../lib/apiPage";
import {
  ALL_CALLS,
  type CallBin,
  type CallFilter,
  callBins,
  clock,
  commonValues,
  filterCalls,
  lambdaRunRoute,
  statusCounts,
  wholePercent,
} from "../../lib/apiTabs";
import { Icon } from "../Icon";
import { CHIP, GHOST, OV_ENTER, QUIET } from "../look";
import { BUTTON, GROUP } from "../overview/Parts";
import { CallTrip } from "./CallTrip";
import {
  Command,
  LogNote,
  MONO,
  PANEL,
  PANEL_HEAD,
  SIDE_COLUMNS,
  StatusPill,
  type TabPlace,
  TabState,
  Unread,
  useReadings,
  useTab,
  WindowBar,
} from "./TabParts";

const SHOWN_AT_FIRST = 60;
const BARS_HEIGHT = 96;
const PERCENT = 100;
const FEWEST_TICKS = 4;

const CHIPS: { key: string; label: string }[] = [
  { key: "all", label: "All calls" },
  { key: "failed", label: "Failed" },
  { key: "5xx", label: "Server errors 5xx" },
  { key: "4xx", label: "Refused 4xx" },
  { key: "2xx", label: "Answered 2xx" },
  { key: "limit", label: "Ran into the limit" },
];
const CHIP_WORDS: Record<string, string> = {
  all: "calls",
  failed: "failed calls",
  "5xx": "server errors",
  "4xx": "refused calls",
  "2xx": "answered calls",
  limit: "calls that ran into the limit",
};

const SEARCH = [
  "aa-ag-search tw:flex tw:items-center tw:gap-2 tw:flex-1 tw:min-w-[260px] tw:py-[5px] tw:px-2.5",
  "tw:border tw:border-line-2 tw:rounded-[7px] tw:bg-surface tw:text-muted",
  "tw:[&_input]:flex-1 tw:[&_input]:border-0 tw:[&_input]:bg-transparent tw:[&_input]:[font:inherit]",
  "tw:[&_input]:text-ink tw:[&_input]:outline-none tw:focus-within:border-accent",
].join(" ");
const MENU = [
  "aa-ag-menu tw:py-1 tw:px-2.5 tw:border tw:border-line-2 tw:rounded-full tw:bg-surface tw:text-ink",
  "tw:text-[.82rem] tw:[font-family:inherit] tw:max-w-[220px] tw:cursor-pointer tw:hover:border-accent",
].join(" ");
const BAR = [
  "aa-ag-bin tw:flex tw:flex-col-reverse tw:flex-1 tw:min-w-0 tw:h-full tw:p-0 tw:px-px tw:border-0",
  "tw:bg-transparent tw:cursor-pointer tw:rounded-sm tw:hover:bg-paper",
  "tw:[&>i]:block tw:[&>i]:w-full tw:[&>i]:rounded-[1.5px] tw:[&>i]:origin-bottom",
  "tw:motion-safe:[&>i]:[animation:aa-grow-up_.6s_both]",
  "tw:[&.aa-on]:bg-accent-soft tw:[.aa-narrowed_&:not(.aa-on)]:opacity-45",
].join(" ");
const COLUMNS_OF_ROW = "tw:grid tw:grid-cols-[54px_48px_minmax(0,1fr)_170px_110px] tw:gap-3 tw:items-center";
const ROW = [
  `aa-ag-call ${COLUMNS_OF_ROW} tw:w-full tw:py-2 tw:px-3.5 tw:border-0 tw:border-t tw:border-line`,
  "tw:bg-transparent tw:text-left tw:text-ink tw:text-[.82rem] tw:[font:inherit] tw:cursor-pointer",
  "tw:hover:bg-paper tw:[&.aa-on]:bg-accent-soft",
].join(" ");
const HEAD = [
  `${COLUMNS_OF_ROW} tw:py-2 tw:px-3.5 tw:bg-paper tw:text-muted tw:text-[.7rem] tw:font-semibold`,
  "tw:uppercase tw:tracking-[.06em]",
].join(" ");
const LATENCY = [
  "aa-ag-took tw:relative tw:h-1.5 tw:mr-[54px] tw:rounded-[3px] tw:bg-paper-2",
  "tw:[&>i]:absolute tw:[&>i]:inset-y-0 tw:[&>i]:left-0 tw:[&>i]:rounded-[3px] tw:[&>i]:bg-accent",
  "tw:[&>i]:opacity-75 tw:[&.aa-bad>i]:bg-bad tw:[&.aa-bad>i]:opacity-90",
  "tw:[&>b]:absolute tw:[&>b]:left-[calc(100%+8px)] tw:[&>b]:-top-1.5 tw:[&>b]:text-[.74rem]",
  "tw:[&>b]:font-medium tw:[&>b]:text-muted tw:[&>b]:whitespace-nowrap tw:[&.aa-bad>b]:text-bad",
].join(" ");
const FACTS = [
  "tw:grid tw:grid-cols-[100px_minmax(0,1fr)] tw:gap-x-3 tw:gap-y-[7px] tw:mt-3.5 tw:mb-0 tw:text-[.82rem]",
  "tw:[&_dt]:text-muted tw:[&_dd]:m-0 tw:[&_dd]:font-mono tw:[&_dd]:text-[.76rem] tw:[&_dd]:break-all",
].join(" ");
const WHY = "tw:mt-3 tw:py-2 tw:px-3 tw:rounded-lg tw:bg-bad-soft tw:text-bad tw:text-[.82rem]";

interface Part {
  label: string;
  ms: number;
  colour: string;
}

function parts(call: ListedCall): Part[] {
  const integration = call.integration_ms ?? 0;
  const authorizer = call.authorizer_ms ?? 0;
  const gateway = Math.max(0, (call.latency_ms ?? 0) - integration - authorizer);
  return [
    { label: call.function || "the backend", ms: integration, colour: "var(--accent)" },
    { label: "the authorizer", ms: authorizer, colour: "var(--warn)" },
    { label: "API Gateway", ms: gateway, colour: "var(--line-2)" },
  ].filter((part) => part.ms > 0);
}

function routePath(call: ListedCall): string {
  const shown = call.route || call.path;
  return call.method && shown.startsWith(`${call.method} `) ? shown.slice(call.method.length + 1) : shown;
}

function limitShare(call: ListedCall): number {
  if (!call.waits_ms || call.latency_ms === null) return 0;
  return Math.min(1, call.latency_ms / call.waits_ms);
}

function Bars(props: {
  bins: CallBin[];
  picked: number | null;
  onPick: (start: number | null) => void;
  status: string;
}) {
  const { bins, picked, onPick, status } = props;
  const top = Math.max(1, ...bins.map((bin) => bin.answered + bin.refused + bin.failed));
  const height = (count: number) => `${(count / top) * PERCENT}%`;
  const dim = (family: string) => (status === "all" || status === family ? undefined : 0.3);
  const every = Math.max(1, Math.round(bins.length / FEWEST_TICKS));
  return (
    <>
      <div
        class={`aa-ag-bins tw:flex tw:items-stretch tw:gap-0 tw:border-b tw:border-line${picked === null ? "" : " aa-narrowed"}`}
        style={{ height: `${BARS_HEIGHT}px` }}
      >
        {bins.map((bin, index) => {
          const isOn = bin.start === picked;
          const total = bin.answered + bin.refused + bin.failed;
          return (
            <button
              key={bin.start}
              type="button"
              class={`${BAR}${isOn ? " aa-on" : ""}`}
              aria-pressed={isOn}
              title={`${clock(new Date(bin.start).toISOString())}: ${total} calls, ${bin.refused} refused, ${bin.failed} failed`}
              onClick={() => onPick(isOn ? null : bin.start)}
            >
              <i
                style={{
                  height: height(bin.answered),
                  background: "var(--line-2)",
                  opacity: dim("2xx"),
                  animationDelay: `${index * 8}ms`,
                }}
              />
              <i
                style={{
                  height: height(bin.refused),
                  background: "var(--warn)",
                  opacity: dim("4xx"),
                  animationDelay: `${index * 8}ms`,
                }}
              />
              <i
                style={{
                  height: height(bin.failed),
                  background: "var(--bad)",
                  opacity: dim("5xx"),
                  animationDelay: `${index * 8}ms`,
                }}
              />
            </button>
          );
        })}
      </div>
      <div class="tw:flex tw:justify-between tw:mt-1 tw:text-muted tw:text-[11px]">
        {bins
          .filter((_, index) => index % every === 0)
          .map((bin) => (
            <span key={bin.start}>{clock(new Date(bin.start).toISOString())}</span>
          ))}
        <span>now</span>
      </div>
    </>
  );
}

function Menu(props: {
  label: string;
  value: string;
  options: { value: string; count: number }[];
  onPick: (value: string) => void;
}) {
  const { label, value, options, onPick } = props;
  if (options.length < 2) return null;
  return (
    <select
      class={MENU}
      aria-label={label}
      value={value}
      onChange={(event) => onPick((event.target as HTMLSelectElement).value)}
    >
      <option value="">{`${label}: any`}</option>
      {options.map((option) => (
        <option key={option.value} value={option.value}>{`${option.value} (${option.count})`}</option>
      ))}
    </select>
  );
}

function CallRow({ call, isOn, onPick }: { call: ListedCall; isOn: boolean; onPick: () => void }) {
  const share = limitShare(call);
  return (
    <button type="button" class={`${ROW}${isOn ? " aa-on" : ""}`} aria-pressed={isOn} onClick={onPick}>
      <span class="tw:text-muted tw:[font-variant-numeric:tabular-nums]">{clock(call.time)}</span>
      <StatusPill status={call.status} />
      <span class={`${MONO} tw:whitespace-nowrap tw:overflow-hidden tw:text-ellipsis`}>
        <em class="tw:not-italic tw:text-muted">{`${call.method} `}</em>
        {routePath(call)}
      </span>
      <span class={`${LATENCY}${call.at_limit ? " aa-bad" : ""}`}>
        <i style={{ width: `${Math.max(1.5, share * PERCENT)}%` }} />
        <b>{msWords(call.latency_ms)}</b>
      </span>
      <span class="tw:text-muted tw:text-[.76rem] tw:text-right tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap">
        {call.user || "—"}
      </span>
    </button>
  );
}

function Split({ call }: { call: ListedCall }) {
  const shown = parts(call);
  const total = shown.reduce((sum, part) => sum + part.ms, 0);
  if (!total) return null;
  return (
    <>
      <div class="tw:flex tw:h-3 tw:gap-0.5 tw:mt-2.5 tw:mb-1.5 tw:rounded tw:overflow-hidden" aria-hidden="true">
        {shown.map((part) => (
          <i
            key={part.label}
            class="tw:block"
            style={{ width: `${Math.max(1, (part.ms / total) * PERCENT)}%`, background: part.colour }}
          />
        ))}
      </div>
      <div class="tw:grid tw:gap-[3px] tw:text-[.78rem] tw:text-muted">
        {shown.map((part) => (
          <span key={part.label}>
            <i class="tw:inline-block tw:w-2 tw:h-2 tw:rounded-[2px] tw:mr-1.5" style={{ background: part.colour }} />
            {`${part.label} ${msWords(part.ms)}`}
          </span>
        ))}
      </div>
    </>
  );
}

function CallDetail({ call, command }: { call: ListedCall; command: string }) {
  const share = limitShare(call);
  return (
    <section class={`${PANEL} aa-ag-detail`} aria-label={`The call at ${clock(call.time)}`}>
      <div class={PANEL_HEAD}>
        <StatusPill status={call.status} />
        <span>{readAgo(call.time)}</span>
      </div>
      <h3 class={`tw:mt-1 tw:mb-0.5 tw:font-mono tw:text-[.95rem] tw:font-semibold`}>{call.route || call.path}</h3>
      <p class="tw:m-0 tw:text-muted tw:text-[.8rem]">
        {`${new Date(call.time).toLocaleString("en-GB")}${call.ip ? ` · from ${call.ip}` : ""}`}
      </p>
      <p class="tw:flex tw:items-baseline tw:gap-2.5 tw:mt-3.5 tw:mb-0">
        <b class={`tw:text-[1.6rem] tw:font-semibold tw:tracking-[-.01em]${call.at_limit ? " tw:text-bad" : ""}`}>
          {msWords(call.latency_ms)}
        </b>
        <span class="tw:text-muted tw:text-[.8rem]">
          {call.waits_ms ? `${wholePercent(share)} of the ${msWords(call.waits_ms)} limit` : ""}
        </span>
      </p>
      <Split call={call} />
      <CallTrip call={call} />
      {call.why ? <p class={WHY}>{call.why}</p> : null}
      <dl class={FACTS}>
        <dt>Request ID</dt>
        <dd>{call.request_id || "—"}</dd>
        <dt>User</dt>
        <dd>{call.user || "—"}</dd>
        {call.lambda_request ? (
          <>
            <dt>Lambda run</dt>
            <dd>{`${call.function} · ${call.lambda_request}`}</dd>
          </>
        ) : null}
      </dl>
      <div class="tw:flex tw:flex-wrap tw:gap-2 tw:mt-4">
        {call.function && call.lambda_request ? (
          <a class={BUTTON} href={lambdaRunRoute(call.function, call.lambda_request)}>
            Open the Lambda run
            <Icon of={ExternalLink} size={13} />
          </a>
        ) : null}
        {call.request_id ? <CopyButton text={call.request_id} label="Copy ID" /> : null}
      </div>
      {command ? (
        <>
          <h4 class={`${GROUP} tw:mt-4`}>Call this route again</h4>
          <Command text={command} />
        </>
      ) : null}
    </section>
  );
}

function filterOf(args: Record<string, string>): CallFilter {
  return { ...ALL_CALLS, status: args.status || "all", text: args.q ?? "" };
}

function Body({ tab, place }: { tab: Tab; place: TabPlace }) {
  const [filter, setFilter] = useState<CallFilter>(() => filterOf(place.args));
  const [slice, setSlice] = useState<number | null>(null);
  const [pickedId, setPickedId] = useState("");
  const [shown, setShown] = useState(SHOWN_AT_FIRST);
  const since = tab.api.since ?? "";
  const until = tab.api.until ?? "";
  const bins = callBins(tab.calls, since, until);
  const step = bins.length > 1 ? (bins[1]?.start ?? 0) - (bins[0]?.start ?? 0) : 0;
  const inSlice = (call: ListedCall) => {
    if (slice === null) return true;
    const moment = Date.parse(call.time);
    return moment >= slice && moment < slice + step;
  };
  const kept = filterCalls(tab.calls, filter).filter(inSlice);
  const counts = statusCounts(tab.calls.filter(inSlice));
  const call = kept.find((each) => each.request_id === pickedId) ?? kept[0];
  const change = (next: Partial<CallFilter>) => {
    setFilter({ ...filter, ...next });
    setShown(SHOWN_AT_FIRST);
  };
  const narrowed =
    slice === null
      ? tab.api.window
      : `${clock(new Date(slice).toISOString())} – ${clock(new Date(slice + step).toISOString())}`;
  return (
    <>
      <div class={`aa-ag-filters tw:flex tw:flex-wrap tw:items-center tw:gap-2 ${OV_ENTER}`} style={{ "--aa-step": 0 }}>
        <label class={SEARCH}>
          <Icon of={Search} size={14} />
          <input
            type="search"
            value={filter.text}
            placeholder="Search a route, status, request ID, user or error…"
            onInput={(event) => change({ text: (event.target as HTMLInputElement).value })}
          />
        </label>
        {CHIPS.filter((chip) => chip.key === "all" || counts[chip.key]).map((chip) => (
          <button
            key={chip.key}
            type="button"
            class={`${CHIP}${chip.key === filter.status ? " aa-on" : ""}`}
            aria-pressed={chip.key === filter.status}
            onClick={() => change({ status: chip.key })}
          >
            {chip.label}
            <small class="tw:opacity-70">{counts[chip.key] ?? 0}</small>
          </button>
        ))}
        <Menu
          label="Route"
          value={filter.route}
          options={commonValues(tab.calls, "route")}
          onPick={(route) => change({ route })}
        />
        <Menu
          label="User"
          value={filter.user}
          options={commonValues(tab.calls, "user")}
          onPick={(user) => change({ user })}
        />
      </div>
      <section class={`${PANEL} ${OV_ENTER}`} style={{ "--aa-step": 1 }} aria-label="When calls came">
        <div class={PANEL_HEAD}>
          <h2>{`${kept.length.toLocaleString("en-US")} ${CHIP_WORDS[filter.status] ?? "calls"} in ${narrowed}`}</h2>
          <span>
            {slice === null ? (
              "a bar per slice · grey answered, amber refused, red failed · click a bar to keep it"
            ) : (
              <button type="button" class={GHOST} onClick={() => setSlice(null)}>
                <Icon of={X} />
                {`Back to ${tab.api.window}`}
              </button>
            )}
          </span>
        </div>
        <Bars
          bins={bins}
          picked={slice}
          onPick={setSlice}
          status={filter.status === "failed" ? "5xx" : filter.status}
        />
      </section>
      {call ? (
        <div
          class={`${SIDE_COLUMNS} ${OV_ENTER}`}
          style={{ "--aa-step": 2, gridTemplateColumns: "minmax(0,1fr) 380px" }}
        >
          <div class="aa-ag-calls tw:border tw:border-line tw:rounded-xl tw:bg-surface tw:overflow-auto tw:max-h-[720px]">
            <div class={`${HEAD} tw:sticky tw:top-0 tw:z-1`}>
              <span>Time</span>
              <span>Status</span>
              <span>Route</span>
              <span>Took, of the limit</span>
              <span class="tw:text-right">User</span>
            </div>
            {kept.slice(0, shown).map((each) => (
              <CallRow
                key={each.request_id || each.time}
                call={each}
                isOn={each === call}
                onPick={() => setPickedId(each.request_id)}
              />
            ))}
            <div class="tw:py-2.5 tw:px-3.5 tw:border-t tw:border-line tw:text-center tw:text-muted tw:text-[.8rem]">
              {kept.length > shown ? (
                <button type="button" class={GHOST} onClick={() => setShown(shown + SHOWN_AT_FIRST)}>
                  {`Show ${Math.min(SHOWN_AT_FIRST, kept.length - shown)} more of ${kept.length - shown}`}
                </button>
              ) : (
                "That's every call these keep"
              )}
            </div>
          </div>
          <CallDetail call={call} command={tab.commands[call.route] ?? ""} />
        </div>
      ) : (
        <p class={QUIET}>
          {tab.calls.length
            ? "No call matches: clear the search or pick All calls."
            : `The log holds no call in ${tab.api.window}.`}
        </p>
      )}
    </>
  );
}

/** The Calls tab of the API `place` names, on its stage, for the window its address asks for. */
export function CallsTab({ place }: { place: TabPlace }) {
  const [readings, readAgain] = useReadings();
  const read = useTab<Tab>("calls", place, readings);
  const tab = read.data;
  return (
    <>
      <WindowBar tab="calls" place={place} window={read.window} reading={read.reading} onRead={readAgain} />
      <TabState name={place.name} read={read} what="access log" />
      {tab ? (
        <>
          <LogNote api={tab.api} log={tab.log} />
          <Unread errors={tab.errors} />
          {tab.log.state === "read" ? (
            <Body key={`${tab.read_at}${place.args.q ?? ""}${place.args.status ?? ""}`} tab={tab} place={place} />
          ) : null}
        </>
      ) : null}
    </>
  );
}
