/**
 * What the API page's Errors, Performance, Calls, Routes and Stages tabs share: reading a tab (its stage and window
 * from the address), the bar above it with the time picked and Read again, a status as a coloured pill, the
 * checks that passed, a command whole with Copy, and the notes for an access log that isn't there or couldn't be read.
 */

import { Check, RotateCw } from "lucide-preact";
import { useState } from "preact/hooks";
import type { LogState, TabApi } from "../../api/apiTabs";
import type { PageFinding } from "../../api/errors";
import { CopyButton } from "../../blocks/actions";
import { apiLabelFor, apiPageForAction } from "../../lib/apiPage";
import { apiTabAddress, apiTabPage, tabWindow, windowOptions } from "../../lib/apiTabs";
import { readArgs, type TimeWindow } from "../../lib/timeWindow";
import { CodeText } from "../Coloured";
import { Icon } from "../Icon";
import { B_NOTE, GHOST, OV_ENTER } from "../look";
import { Trouble } from "../nim/Said";
import { Fixes, GROUP, PASSING } from "../overview/Parts";
import { Waiting } from "../scenes/Scene";
import { TimePicker } from "../TimePicker";
import { type Read, useRead } from "../useRead";

export const PANEL = "tw:bg-surface tw:border tw:border-line tw:rounded-xl tw:py-3.5 tw:px-4.5 tw:min-w-0";
export const PANEL_HEAD = [
  "aa-ag-head tw:flex tw:items-baseline tw:justify-between tw:gap-3 tw:mb-3 tw:[&_h2]:m-0 tw:[&_h2]:text-[.95rem]",
  "tw:[&_h2]:font-semibold tw:[&>span]:text-muted tw:[&>span]:text-[.78rem]",
].join(" ");
export const COLUMNS = "tw:grid tw:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] tw:gap-4.5 tw:items-start";
export const SIDE_COLUMNS = "tw:grid tw:grid-cols-[minmax(0,1fr)_360px] tw:gap-4.5 tw:items-start";
export const MONO = "tw:font-mono tw:text-[.78rem]";
export const AXIS = "tw:[&_text]:[font:11px_var(--sans)] tw:[&_text]:fill-muted";
const PILL = [
  "aa-ag-status tw:inline-block tw:min-w-[38px] tw:text-center tw:py-px tw:px-[7px] tw:rounded-full",
  "tw:font-mono tw:text-[.74rem] tw:font-semibold tw:bg-paper-2 tw:text-muted",
  "tw:[&.aa-s5]:bg-bad-soft tw:[&.aa-s5]:text-bad tw:[&.aa-s4]:bg-warn-soft tw:[&.aa-s4]:text-warn",
].join(" ");
const CODE = [
  "aa-ag-code tw:relative tw:m-0 tw:py-2.5 tw:pr-[84px] tw:pl-3 tw:rounded-lg tw:bg-paper tw:border tw:border-line",
  "tw:font-mono tw:text-[.76rem] tw:leading-[1.55] tw:whitespace-pre-wrap tw:[word-break:break-all] tw:text-ink",
  "tw:[&>button]:absolute tw:[&>button]:top-1.5 tw:[&>button]:right-1.5",
].join(" ");

/** The page's place a tab is drawn for: the API as named in the address, its stage and the address's options. */
export interface TabPlace {
  name: string;
  stage: string;
  args: Record<string, string>;
}

/** A tab's data, read for the stage and the window its address asks for (`windowed`), again when `readings` grows. */
export function useTab<T>(
  tab: string,
  place: TabPlace,
  readings: number,
  windowed = true,
): Read<T> & { window: TimeWindow } {
  const now = new Date();
  const window = tabWindow(place.args, now);
  const read = windowed ? readArgs(window, now) : {};
  const base = apiTabAddress(tab, place.name, place.stage, read);
  const address = readings ? `${base}&refresh=true&n=${readings}` : base;
  return { ...useRead<T>(address), window };
}

/** A tab's numbering of Read again: each click reads afresh. */
export function useReadings(): [number, () => void] {
  const [readings, setReadings] = useState(0);
  return [readings, () => setReadings((count) => count + 1)];
}

/** The bar over a windowed tab: the time it reads (picked with the TimePicker) and Read again. */
export function WindowBar(props: {
  tab: string;
  place: TabPlace;
  window: TimeWindow;
  reading: boolean;
  onRead: () => void;
  children?: preact.ComponentChildren;
}) {
  const { tab, place, window, reading, onRead } = props;
  const pick = (picked: TimeWindow) => {
    location.hash = apiTabPage(place.name, tab, place.stage, windowOptions(picked));
  };
  return (
    <div class="aa-ag-bar tw:flex tw:flex-wrap tw:items-center tw:gap-2">
      <TimePicker id={`aa-ag-${tab}-time`} value={window} onPick={pick} />
      {props.children}
      <span class="tw:ml-auto" />
      <ReadAgain reading={reading} onRead={onRead} />
    </div>
  );
}

export function ReadAgain({ reading, onRead }: { reading: boolean; onRead: () => void }) {
  return (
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
  );
}

/** What a tab says while it's read the first time, or when it couldn't be. */
export function TabState({ name, read, what }: { name: string; read: Read<unknown>; what: string }) {
  if (read.error) return <Trouble>{`Couldn't read ${name}'s ${what}: ${read.error}`}</Trouble>;
  if (!read.data && read.reading) return <Waiting service="apigateway">{`Reading ${what}…`}</Waiting>;
  return null;
}

/** A status as a pill: red for a server error, amber for a refused call, grey otherwise. */
export function StatusPill({ status }: { status: number | null }) {
  const family = status === null ? "" : status >= 500 ? " aa-s5" : status >= 400 ? " aa-s4" : "";
  return <span class={`${PILL}${family}`}>{status ?? "—"}</span>;
}

/** The checks that passed, as quiet chips under a label. */
export function Passing({ checks, step = 6 }: { checks: string[]; step?: number }) {
  if (!checks.length) return null;
  return (
    <div class={OV_ENTER} style={{ "--aa-step": step }}>
      <h2 class={GROUP}>Passing</h2>
      <ul class={PASSING}>
        {checks.map((check) => (
          <li key={check}>
            <Icon of={Check} size={13} />
            {check}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** A command whole, as it's to be copied, with Copy in its corner. */
export function Command({ text }: { text: string }) {
  return (
    <pre class={CODE}>
      <CodeText text={text} />
      <CopyButton text={text} />
    </pre>
  );
}

/** Why a tab that reads the access log has nothing from it: the stage keeps none, or it couldn't be read. */
export function LogNote({ api, log }: { api: TabApi; log: LogState }) {
  if (log.state === "none") {
    return (
      <p class={`${B_NOTE} aa-b-warn`}>
        {`Stage ${api.stage || "—"} keeps no access log, so the calls themselves can't be read. The Stages tab has the command that turns it on.`}
      </p>
    );
  }
  if (log.state === "refused") {
    return (
      <p class={`${B_NOTE} aa-b-warn`}>
        {`Its access log ${api.log_group} couldn't be read (${log.code || "refused"}): README lists logs:FilterLogEvents.`}
      </p>
    );
  }
  if (log.truncated) {
    return (
      <p
        class={`${B_NOTE} aa-b-info`}
      >{`The log held more than the newest ${log.calls.toLocaleString("en-US")} calls; these are from them.`}</p>
    );
  }
  return null;
}

/** The parts of a tab that couldn't be read, each in a sentence. */
export function Unread({ errors }: { errors: Record<string, string> }) {
  return (
    <>
      {Object.entries(errors).map(([part, code]) => (
        <p key={part} class={`${B_NOTE} aa-b-warn`}>
          {`Its ${part} couldn't be read (${code}): README lists the read-only permissions.`}
        </p>
      ))}
    </>
  );
}

/** A tab's findings, numbered, each call in them opening its tab of this API's page. */
export function TabFixes({ findings, api, step = 5 }: { findings: PageFinding[]; api: TabApi; step?: number }) {
  if (!findings.length) return null;
  const names = [api.name, api.id];
  return (
    <div class={OV_ENTER} style={{ "--aa-step": step }}>
      <Fixes
        findings={findings}
        passing={[]}
        empty=""
        pageFor={(action) => apiPageForAction(names, action, api.stage)}
        labelFor={apiLabelFor}
        offered={new Set()}
      />
    </div>
  );
}
