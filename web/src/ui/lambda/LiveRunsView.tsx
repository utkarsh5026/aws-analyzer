/**
 * Live over one function: its runs as they go, the ones going counted up against its timeout, or the lines they write,
 * with what's failing beside them.
 */

import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { RunInfo, RunsPage } from "../../api/types";
import { leftOutWords } from "../../lib/following";
import { parseLineQuery } from "../../lib/lineQuery";
import {
  counted,
  type Happening,
  keepsLiveLine,
  keepsLiveRun,
  lineHappenings,
  linesOfRuns,
  liveBoard,
  runHappenings,
} from "../../lib/liveBoard";
import { groupColours } from "../../lib/logsPage";
import { runPage } from "../../lib/runPage";
import { chipOf, mergeRuns } from "../../lib/runs";
import { FoldedLines } from "../live/FoldedLines";
import { LiveView } from "../live/LiveView";
import { ToggleChip } from "../live/ToggleChip";
import { QUIET } from "../look";
import { type Paused, usePaused } from "../Pause";
import { clock, RUN_LIST, RUNS, RunRow } from "./RunList";
import type { LiveRuns } from "./useLiveRuns";

const MS = 1000;
const RUNS_AT_ONCE = 100;
type Shows = "run" | "line";
const SWITCH = [
  "aa-lv-shows tw:inline-flex tw:h-9 tw:border tw:border-line-2 tw:rounded-lg tw:overflow-hidden tw:bg-surface",
  "tw:[&_button]:border-0 tw:[&_button]:[background:none] tw:[&_button]:font-sans tw:[&_button]:text-[.84rem]",
  "tw:[&_button]:px-3 tw:[&_button]:text-muted tw:[&_button]:cursor-pointer tw:[&_.aa-on]:bg-accent-soft",
  "tw:[&_.aa-on]:text-ink tw:[&_.aa-on]:font-semibold",
].join(" ");

/** The time now, a second at a time while something is counting up. */
function useNow(isTicking: boolean): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!isTicking) return;
    const timer = setInterval(() => setNow(Date.now()), MS);
    return () => clearInterval(timer);
  }, [isTicking]);
  return now;
}

/** How long each run going now has run, in ms, by its request ID. */
function useGoing(live: LiveRuns): Map<string, number> {
  const now = useNow(live.running.length > 0 && !live.ended);
  const since = live.ended ? 0 : Math.max(0, now - live.readAt);
  return new Map(live.running.map((run) => [run.request_id, run.seconds * MS + since]));
}

interface RunsListProps {
  runs: RunInfo[];
  page: RunsPage;
  going: Map<string, number>;
  onOpen: () => void;
}

function RunsList({ runs, page, going, onOpen }: RunsListProps) {
  const [open, setOpen] = useState<Set<string>>(new Set());
  const readBefore = useMemo(() => new Set(page.runs.map((run) => run.key)), [page]);
  const toggle = (key: string) => {
    const next = new Set(open);
    if (!next.delete(key)) {
      next.add(key);
      onOpen();
    }
    setOpen(next);
  };
  if (!runs.length) return <p class={QUIET}>No run matches yet. New ones that do show up here.</p>;
  return (
    <>
      <ol class={RUN_LIST} aria-label="Live runs, newest first">
        {runs.slice(0, RUNS_AT_ONCE).map((run) => (
          <RunRow
            key={run.key}
            run={run}
            isOpen={open.has(run.key)}
            isNew={!readBefore.has(run.key)}
            isAsked={false}
            pageAddress={runPage(page.function, run.request_id, run.start)}
            onToggle={() => toggle(run.key)}
            limitMs={page.timeout_s * MS}
            goingMs={going.get(run.request_id)}
          />
        ))}
      </ol>
      {runs.length > RUNS_AT_ONCE ? (
        <p
          class={QUIET}
        >{`${counted(runs.length - RUNS_AT_ONCE, "older run")} not shown: search, or stop Live to see them.`}</p>
      ) : null}
    </>
  );
}

/** The runs held still, each as it is now: their places stay, a run that ends meanwhile says so. */
function heldAsTheyAre(paused: Paused<RunInfo>, latest: RunInfo[]): RunInfo[] {
  if (!paused.isPaused) return latest;
  const byKey = new Map(latest.map((run) => [run.key, run]));
  return paused.shown.map((run) => byKey.get(run.key) ?? run);
}

function followingWords(live: LiveRuns): string {
  const every = live.start ? `, every ${live.start.every} s` : "";
  const going = live.running.length ? `${counted(live.running.length, "run")} going now. ` : "";
  return `${going}Following its new lines${every}`;
}

/** What the view counts, runs or lines, and the errors that were there before Live began. */
function happeningsOf(runs: RunInfo[], page: RunsPage, shows: Shows): { happenings: Happening[]; known: Set<string> } {
  const read = (from: RunInfo[]) =>
    shows === "run" ? runHappenings(from) : lineHappenings(linesOfRuns(from, page.function, page.log_group));
  const known = read(page.runs).filter((each) => each.isError);
  const happenings = read(runs).map((each) => ({ ...each, place: "" }));
  return { happenings, known: new Set(known.map((each) => each.shape)) };
}

interface LiveRunsViewProps {
  name: string;
  page: RunsPage;
  live: LiveRuns;
  onStop: () => void;
  onAgain: () => void;
}

export function LiveRunsView({ name, page, live, onStop, onAgain }: LiveRunsViewProps) {
  const [shows, setShows] = useState<Shows>("run");
  const [words, setWords] = useState("");
  const [picked, setPicked] = useState("");
  const [errorsOnly, setErrorsOnly] = useState(false);
  const [isFolding, setFolding] = useState(true);
  const [showsPlatform, setShowsPlatform] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const going = useGoing(live);

  const latest = useMemo(() => mergeRuns(page.runs, live.runs), [page, live.runs]);
  const paused = usePaused(latest, (run) => run.key, true, page.until);
  const held = heldAsTheyAre(paused, latest);
  const began = Date.parse(page.until);
  const now = live.serverTime || began;
  const from = page.covered_from ?? page.since;
  const board = useMemo(
    () => liveBoard({ ...happeningsOf(latest, page, shows), now, from: Date.parse(from) }),
    [latest, page, shows, now],
  );
  const query = useMemo(() => parseLineQuery(words), [words]);
  const allLines = useMemo(
    () => (shows === "line" ? linesOfRuns(held, page.function, page.log_group) : []),
    [shows, paused.shown, latest],
  );
  const narrowed = { matches: query.matches, errorsOnly, picked, showsPlatform };
  const lines = allLines.filter((line) => keepsLiveLine(line, narrowed));
  const isKept = (run: RunInfo) => keepsLiveRun(run, narrowed) && (!errorsOnly || chipOf("failed").keeps(run));
  const runs = shows === "run" ? held.filter(isKept) : [];
  const show = (wanted: Shows) => {
    setShows(wanted);
    setPicked("");
  };
  const isRuns = shows === "run";
  return (
    <LiveView
      noun={shows}
      stream={live}
      board={board}
      began={began}
      following={followingWords(live)}
      leftOut={leftOutWords(live.cut, live.skipped, "run")}
      knownWords={`New means not among the runs read before Live began, back to ${clock(from)}.`}
      paused={paused}
      heldNoun="run"
      isError={(run) => Boolean(run.error)}
      search={words}
      onSearch={setWords}
      shown={isRuns ? runs.length : lines.length}
      all={isRuns ? held.length : allLines.length}
      picked={picked}
      onPick={setPicked}
      listRef={list}
      onStop={onStop}
      onAgain={onAgain}
      controls={
        <fieldset class={`${SWITCH} tw:m-0 tw:p-0`} aria-label="Show">
          <button type="button" class={isRuns ? "aa-on" : ""} aria-pressed={isRuns} onClick={() => show("run")}>
            Runs
          </button>
          <button type="button" class={isRuns ? "" : "aa-on"} aria-pressed={!isRuns} onClick={() => show("line")}>
            Lines
          </button>
        </fieldset>
      }
      chips={
        <>
          <ToggleChip
            label={isRuns ? "Failed only" : "Errors only"}
            isOn={errorsOnly}
            onToggle={() => setErrorsOnly(!errorsOnly)}
          />
          {isRuns ? null : (
            <>
              <ToggleChip label="Fold repeats" isOn={isFolding} onToggle={() => setFolding(!isFolding)} />
              <ToggleChip
                label="START and REPORT lines"
                title="The lines Lambda writes about each run itself"
                isOn={showsPlatform}
                onToggle={() => setShowsPlatform(!showsPlatform)}
              />
            </>
          )}
        </>
      }
    >
      {isRuns ? (
        <div ref={list} class={`${RUNS} aa-lv-list tw:[scroll-margin-top:calc(var(--bar)+70px)]`}>
          <RunsList runs={runs} page={page} going={going} onOpen={paused.hold} />
        </div>
      ) : (
        <FoldedLines
          lines={lines}
          words={query.words}
          colours={groupColours([page.log_group])}
          isFolding={isFolding}
          listRef={list}
          onOpen={paused.hold}
          empty={`No line of ${name} matches yet. New ones that do show up here.`}
        />
      )}
    </LiveView>
  );
}
