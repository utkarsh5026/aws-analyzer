/**
 * The Logs tab of a function's page: its runs, a line each (when, how it ended, run time, memory, cold start, what
 * failed), read from GET /api/lambda_functions/runs for the window picked, or the runs a search or a request ID finds,
 * each whole. Chips keep the failed, timed out or cold ones without reading again. A click opens the run's lines in
 * a panel beside the list, the matched and failing ones marked, with ‹ › to the runs either side and Esc to close.
 * The address holds the window and the search (and a request ID, which opens that run), so a run can be linked to.
 * Live follows the function's new lines as the explorer's Live tab does (GET /api/live/lambda_functions/lines, every
 * few seconds, at most the stream's minutes): the runs they belong to join the list, the new ones marked, while the
 * tab is open and no search narrows it.
 */

import { ChevronLeft, ChevronRight, Pause, Radio, RotateCw, X } from "lucide-preact";
import { useEffect, useState } from "preact/hooks";
import { api } from "../api/client";
import { follow } from "../api/events";
import type { LinesSample, LiveStart, NoteEvent, RunInfo, RunLine, RunningNow, RunsPage } from "../api/types";
import { CopyButton } from "../blocks/actions";
import { agoText } from "../lib/live";
import { functionPage, LOGS_TAB } from "../lib/pages";
import {
  chipCounts,
  chipOf,
  liveAddress,
  memoryUsed,
  mergeRuns,
  RUN_CHIPS,
  runSummary,
  runsAddress,
  runTime,
  stepRun,
  WINDOWS,
} from "../lib/runs";
import { Icon } from "./Icon";
import { useEscape } from "./useEscape";

const kept = new Map<string, RunsPage>();
const STATUS_WORDS: Record<string, string> = {
  ok: "ok",
  failed: "failed",
  timeout: "timed out",
  logged: "logged an error",
  running: "running",
};
const STATUS_TONES: Record<string, string> = { failed: "bad", timeout: "bad", logged: "warn", ok: "ok", running: "" };

function clock(iso: string, withMs = false): string {
  const when = new Date(iso);
  const time = when.toLocaleTimeString("en-GB", { hour12: false });
  const ms = withMs ? `.${String(when.getMilliseconds()).padStart(3, "0")}` : "";
  const isToday = when.toDateString() === new Date().toDateString();
  return isToday
    ? `${time}${ms}`
    : `${when.toLocaleDateString("en-GB", { day: "numeric", month: "short" })} ${time}${ms}`;
}

function StatusPill({ run }: { run: RunInfo }) {
  return (
    <span class={`aa-pill aa-tone-${STATUS_TONES[run.status] ?? ""}`}>{STATUS_WORDS[run.status] ?? run.status}</span>
  );
}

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

const TICK_MS = 1000;
const NO_LIVE_WITH_SEARCH = "Live follows every new line: clear the search to follow it.";

interface LiveRuns {
  start: LiveStart | null;
  runs: RunInfo[];
  running: RunningNow[];
  note: string;
  ended: string;
  readAt: number;
}

const NOT_FOLLOWING: LiveRuns = { start: null, runs: [], running: [], note: "", ended: "", readAt: 0 };

/** The function's live lines while `round` isn't 0, as runs merged as they come: a new round follows afresh. */
function useLiveRuns(name: string, round: number): LiveRuns {
  const [live, setLive] = useState<LiveRuns>(NOT_FOLLOWING);
  useEffect(() => {
    setLive(NOT_FOLLOWING);
    if (!round) return;
    const stream = follow(
      liveAddress(name),
      {
        start: (data) => setLive((now) => ({ ...now, start: data as LiveStart })),
        sample: (data) => {
          const sample = data as LinesSample;
          setLive((now) => ({
            ...now,
            runs: mergeRuns(now.runs, sample.runs),
            running: sample.running,
            note: "",
            readAt: Date.now(),
          }));
        },
        note: (data) => setLive((now) => ({ ...now, note: (data as NoteEvent).text })),
        done: (data) => setLive((now) => ({ ...now, ended: (data as { reason: string }).reason })),
      },
      () => setLive((now) => ({ ...now, ended: "Lost the connection to the server." })),
    );
    return () => stream.close();
  }, [name, round]);
  return live;
}

function useNow(isTicking: boolean): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!isTicking) return;
    const timer = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(timer);
  }, [isTicking]);
  return now;
}

function liveWords(live: LiveRuns, now: number): string {
  if (!live.readAt) return "Reading its newest lines…";
  const every = live.start ? `new lines every ${live.start.every} s` : "new lines every few seconds";
  const going = live.running.length;
  const running = going ? `, ${going} ${going === 1 ? "run" : "runs"} going now` : "";
  return `Following ${every}, read ${agoText((now - live.readAt) / 1000)}${running}.`;
}

interface LiveLineProps {
  live: LiveRuns;
  onGoOn: () => void;
}

/** What Live is doing: when it last read and what's running, a read that failed, or why it stopped. */
function LiveLine({ live, onGoOn }: LiveLineProps) {
  const isFollowing = !live.ended;
  const now = useNow(isFollowing);
  return (
    <p class="aa-runs-live" role="status">
      <span class={`aa-live-dot${isFollowing ? " aa-on" : ""}`} aria-hidden="true" />
      <span>{live.ended || liveWords(live, now)}</span>
      {live.note ? <span class="aa-bad">{live.note}</span> : null}
      {live.ended ? (
        <button type="button" class="aa-ghost" onClick={onGoOn}>
          Go on
        </button>
      ) : null}
    </p>
  );
}

interface ControlsProps {
  name: string;
  since: string;
  search: string;
  reading: boolean;
  onReadAgain: () => void;
  isLive: boolean;
  onLive: () => void;
}

function LiveButton({ isLive, canFollow, onLive }: { isLive: boolean; canFollow: boolean; onLive: () => void }) {
  return (
    <button
      class={`aa-ghost aa-runs-live-button${isLive ? " aa-on" : ""}`}
      type="button"
      aria-pressed={isLive}
      disabled={!canFollow}
      title={canFollow ? "Follow its new lines as they arrive" : NO_LIVE_WITH_SEARCH}
      onClick={onLive}
    >
      <Icon of={isLive ? Pause : Radio} />
      {isLive ? "Stop live" : "Live"}
    </button>
  );
}

function Controls({ name, since, search, reading, onReadAgain, isLive, onLive }: ControlsProps) {
  const [typed, setTyped] = useState(search);
  const go = (window: string, words: string) => {
    location.hash = functionPage(name, LOGS_TAB, { since: window, search: words.trim() });
  };
  return (
    <form
      class="aa-runs-controls"
      onSubmit={(event) => {
        event.preventDefault();
        go(since, typed);
      }}
    >
      <label class="aa-runs-window">
        <span>From</span>
        <select value={since} onChange={(event) => go(event.currentTarget.value, search)}>
          <option value="">the last hour</option>
          {WINDOWS.map((window) => (
            <option key={window} value={window}>{`the last ${window}`}</option>
          ))}
        </select>
      </label>
      <input
        type="search"
        class="aa-runs-search"
        aria-label="Search the lines"
        placeholder="Search every line: KeyError, an order ID, a request ID… (AND, OR, NOT)"
        value={typed}
        onInput={(event) => setTyped(event.currentTarget.value)}
      />
      <button class="aa-ghost" type="submit">
        Search
      </button>
      <button class="aa-ghost" type="button" onClick={onReadAgain} disabled={reading}>
        {reading ? (
          "Reading…"
        ) : (
          <>
            <Icon of={RotateCw} />
            Read again
          </>
        )}
      </button>
      <LiveButton isLive={isLive} canFollow={!search} onLive={onLive} />
    </form>
  );
}

function Chips({ runs, picked, onPick }: { runs: RunInfo[]; picked: string; onPick: (key: string) => void }) {
  const counts = chipCounts(runs);
  return (
    <fieldset class="aa-runs-chips">
      <legend class="aa-sr">Keep only</legend>
      {RUN_CHIPS.map((chip) => (
        <button
          key={chip.key}
          type="button"
          class={`aa-chip${chip.key === picked ? " aa-on" : ""}`}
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

interface RunRowProps {
  run: RunInfo;
  isOpen: boolean;
  isNew: boolean;
  onOpen: () => void;
}

function RunRow({ run, isOpen, isNew, onOpen }: RunRowProps) {
  const classes = `aa-run-row${isOpen ? " aa-on" : ""}${isNew ? " aa-run-new" : ""}`;
  return (
    <li>
      <button type="button" class={classes} aria-expanded={isOpen} onClick={onOpen}>
        <span class="aa-run-when">{clock(run.start)}</span>
        <StatusPill run={run} />
        <span class="aa-run-time">{runTime(run.duration_ms)}</span>
        <span class="aa-run-memory">{memoryUsed(run)}</span>
        <span class="aa-run-cold">{run.cold ? "cold" : ""}</span>
        <span class="aa-run-summary">{runSummary(run)}</span>
      </button>
    </li>
  );
}

function lineClass(line: RunLine): string {
  if (line.error) return "aa-line aa-line-error";
  if (line.report) return "aa-line aa-line-report";
  return "aa-line";
}

/** A run's lines, oldest first, each with its time; the ones that report an error or matched a search marked. */
export function RunLines({ lines }: { lines: RunLine[] }) {
  return (
    <ol class="aa-run-lines">
      {lines.map((line, index) => (
        <li key={index} class={line.matched ? `${lineClass(line)} aa-line-matched` : lineClass(line)}>
          <span class="aa-line-time">{clock(line.time, true)}</span>
          <span class="aa-line-text">{line.text}</span>
        </li>
      ))}
    </ol>
  );
}

interface PanelProps {
  run: RunInfo;
  previous: RunInfo | null;
  next: RunInfo | null;
  onOpen: (run: RunInfo | null) => void;
}

function RunPanel({ run, previous, next, onOpen }: PanelProps) {
  useEscape(() => onOpen(null));
  return (
    <aside class="aa-run-panel" aria-label={`Run ${run.request_id}`}>
      <div class="aa-run-panel-head">
        <StatusPill run={run} />
        <code title={run.request_id}>{run.request_id.slice(0, 8)}</code>
        <CopyButton text={run.request_id} label="Copy ID" />
        <span class="aa-run-panel-nav">
          <button
            type="button"
            class="aa-ghost"
            disabled={!previous}
            onClick={() => onOpen(previous)}
            title="Newer"
            aria-label="Newer"
          >
            <Icon of={ChevronLeft} alone />
          </button>
          <button
            type="button"
            class="aa-ghost"
            disabled={!next}
            onClick={() => onOpen(next)}
            title="Older"
            aria-label="Older"
          >
            <Icon of={ChevronRight} alone />
          </button>
          <button type="button" class="aa-ghost" onClick={() => onOpen(null)} title="Close (Esc)" aria-label="Close">
            <Icon of={X} alone />
          </button>
        </span>
      </div>
      <dl class="aa-run-facts">
        <div>
          <dt>Started</dt>
          <dd>{clock(run.start, true)}</dd>
        </div>
        <div>
          <dt>Ran for</dt>
          <dd>{`${runTime(run.duration_ms)}${run.billed_ms !== null ? ` (billed ${runTime(run.billed_ms)})` : ""}`}</dd>
        </div>
        <div>
          <dt>Memory</dt>
          <dd>{memoryUsed(run) || "—"}</dd>
        </div>
        <div>
          <dt>Start</dt>
          <dd>{run.cold ? `cold${run.init_ms !== null ? `, ${runTime(run.init_ms)} to start` : ""}` : "warm"}</dd>
        </div>
        {run.version ? (
          <div>
            <dt>Version</dt>
            <dd>{run.version}</dd>
          </div>
        ) : null}
      </dl>
      {run.error ? <p class="aa-run-error">{run.error.summary}</p> : null}
      <RunLines lines={run.lines} />
    </aside>
  );
}

function readNote(page: RunsPage, count: number, shown: number): string {
  const words = page.search ? ` holding ${page.search}` : "";
  const base = `${count} ${count === 1 ? "run" : "runs"}${words} since ${clock(page.since)}`;
  const kept = shown === count ? "" : `, ${shown} shown`;
  if (page.truncated && page.covered_from)
    return `${base}${kept}. The read stopped at its limit: lines back to ${clock(page.covered_from)}.`;
  return `${base}${kept}.`;
}

function EmptyNote({ page }: { page: RunsPage }) {
  const latest = page.latest ? ` Its newest line was at ${clock(page.latest)}: pick a longer window above.` : "";
  const what = page.search ? `holding ${page.search}` : "";
  return <p class="aa-quiet">{`No runs ${what} since ${clock(page.since)}.${latest}`}</p>;
}

/** The Logs tab: its controls, then the runs read and the one open. */
export function RunsTab({ name, args }: { name: string; args: Record<string, string> }) {
  const since = args.since ?? "";
  const request = args.request ?? "";
  const search = args.search ?? "";
  const address = runsAddress(name, { since, search, request });
  const { page, error, reading, readAgain } = useRunsPage(address);
  const [chip, setChip] = useState("all");
  const [openKey, setOpenKey] = useState("");
  const canFollow = !(request || search);
  const [liveRound, setLiveRound] = useState(0);
  const live = useLiveRuns(name, canFollow ? liveRound : 0);
  const isLive = canFollow && liveRound > 0;

  useEffect(() => {
    const asked = page?.runs.find((run) => run.request_id === request);
    if (asked) setOpenKey(asked.key);
  }, [page, request]);

  const read = page?.runs ?? [];
  const runs = isLive ? mergeRuns(read, live.runs) : read;
  const readKeys = new Set(read.map((run) => run.key));
  const shown = runs.filter(chipOf(chip).keeps);
  const open = shown.find((run) => run.key === openKey) ?? null;
  const openRun = (run: RunInfo | null) => setOpenKey(run?.key ?? "");
  return (
    <section class="aa-runs" aria-label="Runs">
      <Controls
        key={address}
        name={name}
        since={since}
        search={request || search}
        reading={reading}
        onReadAgain={readAgain}
        isLive={isLive}
        onLive={() => setLiveRound(isLive ? 0 : liveRound + 1)}
      />
      {isLive ? <LiveLine live={live} onGoOn={() => setLiveRound(liveRound + 1)} /> : null}
      {error ? <p class="aa-status aa-bad">{`Couldn't read the runs: ${error}`}</p> : null}
      {!page && reading ? <p class="aa-quiet">Reading its log lines…</p> : null}
      {page ? (
        <>
          <Chips runs={runs} picked={chip} onPick={setChip} />
          {Object.entries(page.errors).map(([part, code]) => (
            <p key={part} class="aa-status aa-bad">{`Couldn't read its ${part}: ${code}.`}</p>
          ))}
          {runs.length ? (
            <p class="aa-quiet aa-runs-note">{readNote(page, runs.length, shown.length)}</p>
          ) : (
            <EmptyNote page={page} />
          )}
          <div class={`aa-runs-body${open ? " aa-with-panel" : ""}`}>
            <ol class="aa-run-list">
              {shown.map((run) => (
                <RunRow
                  key={run.key}
                  run={run}
                  isOpen={run.key === openKey}
                  isNew={isLive && !readKeys.has(run.key)}
                  onOpen={() => openRun(run.key === openKey ? null : run)}
                />
              ))}
            </ol>
            {open ? (
              <RunPanel
                run={open}
                previous={stepRun(shown, open.key, -1)}
                next={stepRun(shown, open.key, 1)}
                onOpen={openRun}
              />
            ) : null}
          </div>
        </>
      ) : null}
    </section>
  );
}
