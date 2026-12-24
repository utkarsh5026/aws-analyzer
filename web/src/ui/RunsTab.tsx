/**
 * The Logs tab of a function's page: its runs, a line each (when, how it ended, run time, memory, cold start, what
 * failed), read from GET /api/lambda_functions/runs for the window picked, or the runs a search or a request ID finds,
 * each whole. Chips keep the failed, timed out or cold ones without reading again. A click opens the run in place
 * under its row, the list's full width (its numbers and lambda/RunLog: a failed run on the lines around its problem);
 * several can be open at once, and Fold closes them all.
 * The search box takes words, or a query of the runs' fields (duration > 15s and cold, rows > 1000), which the server
 * reads as runs() does; Fields lists the ones the runs have, Sort orders them by any of them and Group by sums them up
 * per value of one (lambda/RunsQuery), a group's click keeping its runs in the list.
 * The address holds the window, the search, the sort and the grouping (and a request ID, which opens that run), so a
 * run can be linked to.
 * Live follows the function's new lines (GET /api/live/lambda_functions/lines, every few seconds, at most the stream's
 * minutes) and takes the tab's place while it runs (lambda/LiveRunsView), when the window runs up to now and no search
 * narrows it. Stopping it keeps the runs it brought, marked, and following again goes on from its last read.
 */

import { Radio, RotateCw } from "lucide-preact";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { api } from "../api/client";
import type { RunField, RunInfo, RunsPage } from "../api/types";
import { functionPage, LOGS_TAB } from "../lib/pages";
import { runPage } from "../lib/runPage";
import {
  chipCounts,
  chipOf,
  groupRuns,
  mergeRuns,
  queryNote,
  RUN_CHIPS,
  runGroupings,
  runOrders,
  runsAddress,
  withField,
} from "../lib/runs";
import { dayWords, readArgs, type TimeWindow, windowArgs, windowFromArgs } from "../lib/timeWindow";
import { Icon } from "./Icon";
import { LiveRunsView } from "./lambda/LiveRunsView";
import { clock, RUN_LIST, RUNS, RunRow } from "./lambda/RunList";
import { FieldsList, GroupTable, RunsMenu } from "./lambda/RunsQuery";
import { useLiveRuns } from "./lambda/useLiveRuns";
import { CHIP, GHOST, QUIET, SR, STATUS } from "./look";
import { Nothing, SmallTrouble, Trouble } from "./nim/Said";
import { Waiting } from "./scenes/Scene";
import { TimePicker } from "./TimePicker";

const RUNS_SEARCH = [
  "aa-runs-search tw:py-[5px] tw:px-2.5 tw:border tw:border-line-2 tw:rounded-[7px] tw:bg-surface",
  "tw:[flex:1_1_320px] tw:min-w-0",
].join(" ");

const kept = new Map<string, RunsPage>();
const DEFAULT_WINDOW = "1h";
/** The runs read for an address, kept for the session; `again` reads afresh. */
function useRunsPage(address: string) {
  const [page, setPage] = useState<RunsPage | null>(kept.get(address) ?? null);
  const [error, setError] = useState("");
  const [reading, setReading] = useState(false);

  const read = async (again: boolean) => {
    if (!again && kept.has(address)) {
      setPage(kept.get(address) ?? null);
      return;
    }
    setReading(true);
    setError("");
    try {
      const answer = await api<RunsPage>(address);
      kept.set(address, answer);
      setPage(answer);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem));
    } finally {
      setReading(false);
    }
  };

  useEffect(() => {
    read(false);
  }, [address]);

  return { page, error, reading, readAgain: () => read(true) };
}

const NO_LIVE_WITH_SEARCH = "Live follows every new line: clear the search to follow it.";
const NO_LIVE_IN_THE_PAST = "Live follows new lines: pick a window that runs up to now (the last hour, the last day…).";
const NO_LIVE_SORTED = "Live adds new runs at the top: go back to newest first, without grouping, to follow it.";
const SEARCH_HINT =
  "Search every line (KeyError, an order ID; AND, OR, NOT) or ask the fields: duration > 15s and cold";

/** Where the tab goes: the window, the search, the sort and the grouping, each as the address holds it. */
interface Asked {
  window: TimeWindow;
  search: string;
  sort: string;
  group: string;
}

function askedRoute(name: string, asked: Asked): string {
  return functionPage(name, LOGS_TAB, {
    ...windowArgs(asked.window),
    search: asked.search.trim(),
    sort: asked.sort,
    group: asked.group,
  });
}

interface ControlsProps {
  name: string;
  asked: Asked;
  fields: RunField[];
  reading: boolean;
  onReadAgain: () => void;
  liveWhy: string;
  onLive: () => void;
}

interface LiveButtonProps {
  why: string;
  onLive: () => void;
}

/** Live, or why it can't follow here ('' when it can). */
function LiveButton({ why, onLive }: LiveButtonProps) {
  return (
    <button
      class={`${GHOST} aa-runs-live-button`}
      type="button"
      disabled={Boolean(why)}
      title={why || "Follow its new lines as they arrive"}
      onClick={onLive}
    >
      <Icon of={Radio} />
      Live
    </button>
  );
}

function Controls({ name, asked, fields, reading, onReadAgain, liveWhy, onLive }: ControlsProps) {
  const [typed, setTyped] = useState(asked.search);
  const box = useRef<HTMLInputElement>(null);
  const go = (picked: TimeWindow, words: string) => {
    location.hash = askedRoute(name, { ...asked, window: picked, search: words });
  };
  return (
    <form
      class="aa-runs-controls tw:flex tw:flex-wrap tw:items-center tw:gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        go(asked.window, typed);
      }}
    >
      <TimePicker id="aa-runs-time" value={asked.window} onPick={(picked) => go(picked, asked.search)} allowDays />
      <input
        ref={box}
        type="search"
        class={RUNS_SEARCH}
        aria-label="Search the lines, or ask the runs' fields"
        placeholder={SEARCH_HINT}
        value={typed}
        onInput={(event) => setTyped(event.currentTarget.value)}
      />
      <button class={GHOST} type="submit">
        Search
      </button>
      {fields.length ? (
        <FieldsList
          fields={fields}
          onPick={(field) => {
            setTyped(withField(typed, field));
            box.current?.focus();
          }}
        />
      ) : null}
      <button class={GHOST} type="button" onClick={onReadAgain} disabled={reading}>
        {reading ? (
          "Reading…"
        ) : (
          <>
            <Icon of={RotateCw} />
            Read again
          </>
        )}
      </button>
      <LiveButton why={liveWhy} onLive={onLive} />
    </form>
  );
}

function Chips({ runs, picked, onPick }: { runs: RunInfo[]; picked: string; onPick: (key: string) => void }) {
  const counts = chipCounts(runs);
  return (
    <fieldset class="aa-runs-chips tw:flex tw:flex-wrap tw:gap-1.5 tw:m-0 tw:p-0 tw:border-0">
      <legend class={SR}>Keep only</legend>
      {RUN_CHIPS.map((chip) => (
        <button
          key={chip.key}
          type="button"
          class={`${CHIP}${chip.key === picked ? " aa-on" : ""}`}
          aria-pressed={chip.key === picked}
          disabled={chip.key !== "all" && !counts[chip.key]}
          onClick={() => onPick(chip.key)}
        >
          {`${chip.label} ${counts[chip.key] ?? 0}`}
        </button>
      ))}
    </fieldset>
  );
}

const STILL_NOW_MS = 120_000;

/** When the runs were read from: 'since 14:20', 'since 3 Nov 00:00:00 to 10 Nov 00:00:00', or 'on Nov 9, Nov 27'. */
function readWhen(page: RunsPage): string {
  if (page.days?.length) return `on ${page.days.map((day) => dayWords(day, new Date())).join(", ")}`;
  const endsEarlier = Date.now() - Date.parse(page.until) > STILL_NOW_MS;
  return `since ${clock(page.since)}${endsEarlier ? ` to ${clock(page.until)}` : ""}`;
}

function readNote(page: RunsPage, count: number, shown: number): string {
  const words = page.search ? ` holding ${page.search}` : "";
  const base = `${count} ${count === 1 ? "run" : "runs"}${words} ${readWhen(page)}`;
  const kept = shown === count ? "" : `, ${shown} shown`;
  if (page.truncated && page.covered_from)
    return `${base}${kept}. The read stopped at its limit: lines back to ${clock(page.covered_from)}.`;
  return `${base}${kept}.`;
}

/** Whether the function has no log group: Lambda makes it on the first run, so there's nothing that failed to be read. */
function hasNoLogGroup(page: RunsPage): boolean {
  return page.errors.logs === "ResourceNotFoundException";
}

function EmptyNote({ page }: { page: RunsPage }) {
  if (hasNoLogGroup(page))
    return (
      <Nothing>
        <p class={QUIET}>
          No logs yet: this function has no log group. Lambda makes one on the first run, as long as the function's role
          may write logs.
        </p>
      </Nothing>
    );
  const latest = page.latest ? ` Its newest line was at ${clock(page.latest)}: pick a longer time above.` : "";
  const what = page.search ? `holding ${page.search}` : "";
  return (
    <Nothing mood={page.search ? "puzzled" : "empty"}>
      <p class={QUIET}>{`No runs ${what} ${readWhen(page)}.${latest}`}</p>
    </Nothing>
  );
}

/**
 * Why Live can't follow here ('' when it can): a search narrows the runs, the window ends before now, or the runs are
 * sorted or grouped, where new ones wouldn't go at the top.
 */
function liveBlocked(asked: Asked, request: string): string {
  if (request || asked.search) return NO_LIVE_WITH_SEARCH;
  if (asked.window.kind !== "recent") return NO_LIVE_IN_THE_PAST;
  if (asked.sort || asked.group) return NO_LIVE_SORTED;
  return "";
}

interface ArrangeProps {
  name: string;
  asked: Asked;
  fields: RunField[];
}

/** Sort and Group by, each a new read of the same window and search. */
function Arrange({ name, asked, fields }: ArrangeProps) {
  return (
    <div class="aa-runs-arrange tw:flex tw:flex-wrap tw:gap-3 tw:ml-auto">
      <RunsMenu
        label="Sort"
        choices={runOrders(fields, asked.sort).map((order) => ({ label: order.label, value: order.sort }))}
        value={asked.sort}
        onPick={(sort) => {
          location.hash = askedRoute(name, { ...asked, sort });
        }}
      />
      <RunsMenu
        label="Group by"
        choices={runGroupings(fields, asked.group).map((grouping) => ({
          label: grouping.label,
          value: grouping.field,
        }))}
        value={asked.group}
        onPick={(group) => {
          location.hash = askedRoute(name, { ...asked, group });
        }}
      />
    </div>
  );
}

function toggled(keys: Set<string>, key: string): Set<string> {
  const next = new Set(keys);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  return next;
}

/** The Logs tab: its controls, then the runs read, each opening in place under its row. */
export function RunsTab({ name, args }: { name: string; args: Record<string, string> }) {
  const now = new Date();
  const window = windowFromArgs(args, now, DEFAULT_WINDOW);
  const request = args.request ?? "";
  const asked: Asked = { window, search: args.search ?? "", sort: args.sort ?? "", group: args.group ?? "" };
  const asksTime = Boolean(args.since || args.days);
  const time = request && !asksTime ? {} : readArgs(window, now);
  const address = runsAddress(name, { time, search: asked.search, request, sort: asked.sort, group: asked.group });
  const { page, error, reading, readAgain } = useRunsPage(address);
  const [chip, setChip] = useState("all");
  const [pickedGroup, setPickedGroup] = useState("");
  const [openKeys, setOpenKeys] = useState<Set<string>>(new Set());
  const liveWhy = liveBlocked(asked, request);
  const [liveRound, setLiveRound] = useState(0);
  const live = useLiveRuns(name, liveWhy ? 0 : liveRound, page);
  const isLive = !liveWhy && liveRound > 0;

  useEffect(() => {
    const askedRun = page?.runs.find((run) => run.request_id === request);
    if (askedRun) setOpenKeys((keys) => new Set([...keys, askedRun.key]));
  }, [page, request]);
  useEffect(() => setPickedGroup(""), [address]);

  const read = page?.runs ?? [];
  const runs = useMemo(() => (liveWhy ? read : mergeRuns(read, live.runs)), [page, live.runs, liveWhy]);
  const readKeys = new Set(read.map((run) => run.key));
  const groups = page?.groups ?? [];
  const fields = page?.fields ?? [];
  const shown = groupRuns(runs, groups, pickedGroup).filter(chipOf(chip).keeps);
  const note = page ? queryNote(page) : "";
  const openCount = shown.filter((run) => openKeys.has(run.key)).length;
  if (isLive && page)
    return (
      <section class="aa-runs-live tw:mt-4.5" aria-label="Runs">
        <LiveRunsView
          name={name}
          page={page}
          live={live}
          onStop={() => setLiveRound(0)}
          onAgain={() => setLiveRound(liveRound + 1)}
        />
      </section>
    );
  return (
    <section class={RUNS} aria-label="Runs">
      <Controls
        key={address}
        name={name}
        asked={{ ...asked, search: request || asked.search }}
        fields={fields}
        reading={reading}
        onReadAgain={readAgain}
        liveWhy={liveWhy}
        onLive={() => setLiveRound(liveRound + 1)}
      />
      {error ? <Trouble>{`Couldn't read the runs: ${error}`}</Trouble> : null}
      {!page && reading ? <Waiting service="lambda_functions">Reading its log lines…</Waiting> : null}
      {page ? (
        <>
          <div class="tw:flex tw:flex-wrap tw:items-center tw:gap-3">
            <Chips runs={runs} picked={chip} onPick={setChip} />
            <Arrange name={name} asked={asked} fields={fields} />
          </div>
          {note ? (
            <p
              class={`${QUIET} aa-runs-query tw:m-0 ${page.query?.problem || page.query?.unknown.length ? "tw:text-warn!" : ""}`}
            >
              {note}
            </p>
          ) : null}
          {groups.length ? (
            <GroupTable by={page.group_by ?? ""} groups={groups} picked={pickedGroup} onPick={setPickedGroup} />
          ) : null}
          {Object.entries(hasNoLogGroup(page) ? {} : page.errors).map(([part, code]) => (
            <SmallTrouble key={part} class={STATUS}>{`Couldn't read its ${part}: ${code}.`}</SmallTrouble>
          ))}
          {runs.length ? (
            <p class={`${QUIET} aa-runs-note tw:m-0`}>{readNote(page, runs.length, shown.length)}</p>
          ) : (
            <EmptyNote page={page} />
          )}
          {openCount ? (
            <button
              type="button"
              class={`${GHOST} aa-runs-fold tw:[align-self:flex-start]`}
              onClick={() => setOpenKeys(new Set())}
            >
              {`Fold ${openCount === 1 ? "the open run" : `all ${openCount} open runs`}`}
            </button>
          ) : null}
          <ol class={RUN_LIST} hidden={!shown.length}>
            {shown.map((run) => (
              <RunRow
                key={run.key}
                run={run}
                isOpen={openKeys.has(run.key)}
                isNew={!readKeys.has(run.key)}
                isAsked={run.request_id === request}
                pageAddress={runPage(name, run.request_id, run.start)}
                onToggle={() => setOpenKeys(toggled(openKeys, run.key))}
              />
            ))}
          </ol>
        </>
      ) : null}
    </section>
  );
}
