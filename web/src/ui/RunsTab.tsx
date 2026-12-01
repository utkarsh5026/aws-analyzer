/**
 * The Logs tab of a function's page: its runs, a line each (when, how it ended, run time, memory, cold start, what
 * failed), read from GET /api/lambda_functions/runs for the window picked, or the runs a search or a request ID finds,
 * each whole. Chips keep the failed, timed out or cold ones without reading again. A click opens the run's lines in
 * a panel beside the list, the matched and failing ones marked, with ‹ › to the runs either side and Esc to close.
 * The address holds the window and the search (and a request ID, which opens that run), so a run can be linked to.
 */

import { ChevronLeft, ChevronRight, RotateCw, X } from "lucide-preact";
import { useEffect, useState } from "preact/hooks";
import { api } from "../api/client";
import type { RunInfo, RunLine, RunsPage } from "../api/types";
import { CopyButton } from "../blocks/actions";
import { functionPage, LOGS_TAB } from "../lib/pages";
import { chipCounts, chipOf, memoryUsed, RUN_CHIPS, runSummary, runsAddress, runTime, stepRun } from "../lib/runs";
import { dayWords, readArgs, type TimeWindow, windowArgs, windowFromArgs } from "../lib/timeWindow";
import { Icon } from "./Icon";
import { TimePicker } from "./TimePicker";
import { useEscape } from "./useEscape";

const kept = new Map<string, RunsPage>();
const DEFAULT_WINDOW = "1h";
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

interface ControlsProps {
  name: string;
  window: TimeWindow;
  search: string;
  reading: boolean;
  onReadAgain: () => void;
}

function Controls({ name, window, search, reading, onReadAgain }: ControlsProps) {
  const [typed, setTyped] = useState(search);
  const go = (picked: TimeWindow, words: string) => {
    location.hash = functionPage(name, LOGS_TAB, { ...windowArgs(picked), search: words.trim() });
  };
  return (
    <form
      class="aa-runs-controls"
      onSubmit={(event) => {
        event.preventDefault();
        go(window, typed);
      }}
    >
      <TimePicker id="aa-runs-time" value={window} onPick={(picked) => go(picked, search)} allowDays />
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

function RunRow({ run, isOpen, onOpen }: { run: RunInfo; isOpen: boolean; onOpen: () => void }) {
  return (
    <li>
      <button type="button" class={`aa-run-row${isOpen ? " aa-on" : ""}`} aria-expanded={isOpen} onClick={onOpen}>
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

const STILL_NOW_MS = 120_000;

/** When the runs were read from: 'since 14:20', 'since 3 Nov 00:00:00 to 10 Nov 00:00:00', or 'on Nov 9, Nov 27'. */
function readWhen(page: RunsPage): string {
  if (page.days?.length) return `on ${page.days.map((day) => dayWords(day, new Date())).join(", ")}`;
  const endsEarlier = Date.now() - Date.parse(page.until) > STILL_NOW_MS;
  return `since ${clock(page.since)}${endsEarlier ? ` to ${clock(page.until)}` : ""}`;
}

function readNote(page: RunsPage, shown: number): string {
  const words = page.search ? ` holding ${page.search}` : "";
  const count = page.runs.length;
  const base = `${count} ${count === 1 ? "run" : "runs"}${words} ${readWhen(page)}`;
  const kept = shown === page.runs.length ? "" : `, ${shown} shown`;
  if (page.truncated && page.covered_from)
    return `${base}${kept}. The read stopped at its limit: lines back to ${clock(page.covered_from)}.`;
  return `${base}${kept}.`;
}

function EmptyNote({ page }: { page: RunsPage }) {
  const latest = page.latest ? ` Its newest line was at ${clock(page.latest)}: pick a longer time above.` : "";
  const what = page.search ? `holding ${page.search}` : "";
  return <p class="aa-quiet">{`No runs ${what} ${readWhen(page)}.${latest}`}</p>;
}

/** The Logs tab: its controls, then the runs read and the one open. */
export function RunsTab({ name, args }: { name: string; args: Record<string, string> }) {
  const now = new Date();
  const window = windowFromArgs(args, now, DEFAULT_WINDOW);
  const request = args.request ?? "";
  const search = args.search ?? "";
  const asksTime = Boolean(args.since || args.days);
  const time = request && !asksTime ? {} : readArgs(window, now);
  const address = runsAddress(name, { time, search, request });
  const { page, error, reading, readAgain } = useRunsPage(address);
  const [chip, setChip] = useState("all");
  const [openKey, setOpenKey] = useState("");

  useEffect(() => {
    const asked = page?.runs.find((run) => run.request_id === request);
    if (asked) setOpenKey(asked.key);
  }, [page, request]);

  const shown = page ? page.runs.filter(chipOf(chip).keeps) : [];
  const open = shown.find((run) => run.key === openKey) ?? null;
  const openRun = (run: RunInfo | null) => setOpenKey(run?.key ?? "");
  return (
    <section class="aa-runs" aria-label="Runs">
      <Controls
        key={address}
        name={name}
        window={window}
        search={request || search}
        reading={reading}
        onReadAgain={readAgain}
      />
      {error ? <p class="aa-status aa-bad">{`Couldn't read the runs: ${error}`}</p> : null}
      {!page && reading ? <p class="aa-quiet">Reading its log lines…</p> : null}
      {page ? (
        <>
          <Chips runs={page.runs} picked={chip} onPick={setChip} />
          {Object.entries(page.errors).map(([part, code]) => (
            <p key={part} class="aa-status aa-bad">{`Couldn't read its ${part}: ${code}.`}</p>
          ))}
          {page.runs.length ? (
            <p class="aa-quiet aa-runs-note">{readNote(page, shown.length)}</p>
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
