/**
 * The newest lines of every busy log group, together (`#/cloudwatch_logs/lines`): the search, what the lines say as one
 * sentence, when they were written, the same error counted once, the log groups they came from, and the lines
 * themselves. Live puts new lines above them as they're written.
 */

import { RotateCw } from "lucide-preact";
import { useEffect, useMemo, useState } from "preact/hooks";
import type { LinesPage, LogsNote, PageLine, PageProblem, SearchedGroup } from "../../api/logs";
import { Prose } from "../../blocks/actions";
import { readAgo } from "../../lib/ago";
import { cameSince, leftOutWords } from "../../lib/following";
import {
  ALL_LINES,
  groupColours,
  groupLinesPage,
  LINES_SHOWN,
  type LogsSearch,
  linesAddress,
  linesPage,
  linesShown,
  lineTime,
  liveLinesAddress,
  type Narrowed,
  searchFromArgs,
  withNewLines,
} from "../../lib/logsPage";
import { Icon } from "../Icon";
import { B_NOTE, GHOST, OV_ENTER, OV_PANEL, OV_PANEL_HEAD, QUIET } from "../look";
import { Nothing, Trouble } from "../nim/Said";
import { Counted, STRIP, Stat, VerdictPanel, whole } from "../overview/Parts";
import { PauseButton, type Paused, usePaused } from "../Pause";
import { Waiting } from "../scenes/Scene";
import { useRead } from "../useRead";
import { Histogram } from "./Histogram";
import { GroupDot, LineList } from "./LineList";
import { SearchBar } from "./SearchBar";
import { type LiveLines, useLiveLines } from "./useLiveLines";

const COLUMNS = "tw:grid tw:grid-cols-[minmax(0,1fr)_minmax(300px,360px)] tw:gap-4.5 tw:items-start";
const SIDE = "tw:flex tw:flex-col tw:gap-4.5 tw:min-w-0";
const ROWS = "tw:m-0 tw:p-0 tw:list-none tw:[&_>_li+li]:border-t tw:[&_>_li+li]:border-t-line";
const PROBLEM = [
  "aa-lg-problem tw:grid tw:grid-cols-[2.2em_minmax(0,1fr)] tw:gap-x-3 tw:w-full tw:py-2 tw:px-2 tw:border-0",
  "tw:[background:none] tw:[font:inherit] tw:text-ink tw:text-left tw:cursor-pointer tw:rounded-md tw:hover:bg-paper",
  "tw:[&.aa-on]:bg-accent-soft",
].join(" ");
const GROUP_ROW = [
  "aa-lg-group tw:grid tw:grid-cols-[10px_minmax(0,1fr)_auto] tw:gap-2 tw:items-center tw:py-1.5 tw:text-[.84rem]",
  "tw:[&_a]:font-mono tw:[&_a]:text-[.8rem] tw:[&_a]:overflow-hidden tw:[&_a]:text-ellipsis tw:[&_a]:whitespace-nowrap",
].join(" ");
const LIVE_DOT = [
  "aa-live-dot tw:inline-block tw:w-2 tw:h-2 tw:rounded-full tw:bg-line-2 tw:[&.aa-on]:bg-ok",
  "tw:motion-safe:[&.aa-on]:[animation:aa-pulse_2s_ease-in-out_infinite]",
].join(" ");

function Notes({ notes }: { notes: LogsNote[] }) {
  return (
    <>
      {notes.map((note, index) => (
        <p key={index} class={`${B_NOTE} aa-b-${note.level}`}>
          <Prose parts={note.parts} />
        </p>
      ))}
    </>
  );
}

function Strip({ page }: { page: LinesPage }) {
  const { totals } = page;
  return (
    <dl class={`${STRIP} ${OV_ENTER}`} style={{ "--aa-step": 1 }}>
      <Stat label={totals.cut_short ? "Newest lines read" : "Lines"}>
        <dd>
          <Counted value={totals.lines} format={whole} />
        </dd>
      </Stat>
      <Stat label="Errors" tone={totals.errors ? "bad" : ""}>
        <dd>
          <Counted value={totals.errors} format={whole} />
        </dd>
      </Stat>
      <Stat label="Different errors">
        <dd>
          <Counted value={totals.problems} format={whole} />
        </dd>
      </Stat>
      <Stat label="Log groups with lines">
        <dd>
          <Counted value={totals.holding} format={whole} />
          <small>{`of ${whole(totals.searched)} read`}</small>
        </dd>
      </Stat>
    </dl>
  );
}

function problemPlaces(problem: PageProblem): string {
  const [first, ...rest] = problem.groups;
  if (!first) return "";
  return rest.length ? `${problem.groups.length} log groups` : first[0];
}

interface ProblemsProps {
  problems: PageProblem[];
  picked: number | null;
  onPick: (problem: number | null) => void;
}

function Problems({ problems, picked, onPick }: ProblemsProps) {
  const now = new Date();
  return (
    <section class={`${OV_PANEL} ${OV_ENTER}`} style={{ "--aa-step": 3 }} aria-label="What keeps failing">
      <div class={OV_PANEL_HEAD}>
        <h2>What keeps failing</h2>
        <span>click one to see its lines</span>
      </div>
      {problems.length ? null : <p class={QUIET}>No line reports an error.</p>}
      <ul class={ROWS}>
        {problems.map((problem, place) => (
          <li key={place}>
            <button
              type="button"
              class={`${PROBLEM}${picked === place ? " aa-on" : ""}`}
              aria-pressed={picked === place}
              onClick={() => onPick(picked === place ? null : place)}
            >
              <span class="tw:text-bad tw:font-semibold tw:text-right">{`${whole(problem.count)}×`}</span>
              <span class="tw:min-w-0">
                <span class="tw:block tw:font-mono tw:text-[.82rem] tw:[overflow-wrap:anywhere]">
                  {problem.headline}
                </span>
                <span class="tw:text-muted tw:text-[.78rem]">
                  {`${problemPlaces(problem)} · last at ${lineTime(problem.last, now)}`}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function groupWords(group: SearchedGroup): string {
  if (group.problem) return "couldn't read";
  const lines = `${whole(group.lines)}${group.cut_short ? "+" : ""}`;
  if (!group.errors) return lines;
  return `${lines} · ${whole(group.errors)} ${group.errors === 1 ? "error" : "errors"}`;
}

function groupTitle(group: SearchedGroup): string {
  if (group.problem) return `${group.name}: ${group.problem}`;
  if (!group.cut_short || !group.covered_from) return group.name;
  return `${group.name}: only its newest lines were read, back to ${lineTime(group.covered_from, new Date())}`;
}

function Groups({ page, colours }: { page: LinesPage; colours: Map<string, number> }) {
  const said = page.picked_by === "busiest" ? `the busiest ${page.groups.length} of ${whole(page.groups_there)}` : "";
  const told = page.groups.filter((group) => group.lines || group.problem);
  const silent = page.groups.length - told.length;
  return (
    <section class={`${OV_PANEL} ${OV_ENTER}`} style={{ "--aa-step": 4 }} aria-label="Where they came from">
      <div class={OV_PANEL_HEAD}>
        <h2>Where they came from</h2>
        <span>{said}</span>
      </div>
      <ul class={`${ROWS} tw:max-h-[340px] tw:overflow-auto`}>
        {told.map((group) => (
          <li key={group.name} class={GROUP_ROW} title={groupTitle(group)}>
            <GroupDot place={colours.get(group.name) ?? 0} />
            <a href={groupLinesPage([group.name])}>{group.label}</a>
            <span class={group.errors || group.problem ? "tw:text-bad" : "tw:text-muted"}>{groupWords(group)}</span>
          </li>
        ))}
      </ul>
      {silent ? <p class={`${QUIET} tw:mt-2 tw:mb-0`}>{`Nothing found in ${silent} more.`}</p> : null}
    </section>
  );
}

function liveWords(live: LiveLines, newLines: number): string {
  if (live.ended) return live.ended;
  if (!live.readAt) return "Live: reading the newest lines…";
  const every = live.start ? ` every ${live.start.every} s` : "";
  const leftOut = leftOutWords(live.cut, live.skipped, "line");
  const failed = live.failed.length ? ` Couldn't read ${live.failed.join(", ")}.` : "";
  return `Live: following ${live.groups.length} log groups${every}, ${whole(newLines)} new ${newLines === 1 ? "line" : "lines"}.${leftOut ? ` ${leftOut}` : ""}${failed}`;
}

interface LiveLineProps {
  live: LiveLines;
  /** How many of its lines weren't in the list before. */
  newLines: number;
  paused: Paused<PageLine>;
  onAgain: () => void;
}

function LiveLine({ live, newLines, paused, onAgain }: LiveLineProps) {
  return (
    <p class="aa-lg-live tw:flex tw:items-center tw:gap-2 tw:m-0 tw:text-muted tw:text-[.85rem]" role="status">
      <span class={`${LIVE_DOT}${live.ended ? "" : " aa-on"}`} aria-hidden="true" />
      {liveWords(live, newLines)}
      {live.note ? <span class="tw:text-bad">{live.note}</span> : null}
      {live.lines.length ? (
        <PauseButton paused={paused} noun="line" isError={(line) => line.level === "error"} />
      ) : null}
      {live.ended ? (
        <button type="button" class={GHOST} onClick={onAgain}>
          Go on following
        </button>
      ) : null}
    </p>
  );
}

interface TimelineProps {
  page: LinesPage;
  newLines: PageLine[];
  narrowed: Narrowed;
  colours: Map<string, number>;
  onAll: () => void;
}

/** How many lines the picked problem or slice has in all, for when the page holds only the newest of them. */
function foundThere(page: LinesPage, { problem, slice }: Narrowed): number {
  if (problem !== null && slice) return 0;
  if (problem !== null) return page.problems[problem]?.count ?? 0;
  if (slice) return page.buckets.find((bucket) => bucket.start === slice.start)?.lines ?? 0;
  return page.totals.lines;
}

function Timeline({ page, newLines, narrowed, colours, onAll }: TimelineProps) {
  const [most, setMost] = useState(LINES_SHOWN);
  const isNarrowed = narrowed.problem !== null || narrowed.slice !== null;
  const lines = linesShown(isNarrowed ? page.lines : withNewLines(page.lines, newLines), narrowed);
  const missing = foundThere(page, narrowed) - lines.length;
  return (
    <section aria-label="The lines" class="tw:min-w-0">
      <div class="tw:flex tw:items-center tw:gap-3 tw:mb-2">
        <h2 class="tw:m-0 tw:text-[.95rem] tw:font-semibold">
          {isNarrowed ? "The lines picked" : "The lines, newest first"}
        </h2>
        {isNarrowed ? (
          <button type="button" class={GHOST} onClick={onAll}>
            Show them all
          </button>
        ) : null}
      </div>
      {lines.length ? <LineList lines={lines.slice(0, most)} words={page.words} colours={colours} /> : null}
      {lines.length > most ? (
        <button type="button" class={`${GHOST} tw:mt-2.5`} onClick={() => setMost(most + LINES_SHOWN)}>
          {`Show more (${whole(lines.length - most)} left)`}
        </button>
      ) : null}
      {missing > 0 ? (
        <p class={`${QUIET} tw:mt-2`}>
          {`${whole(missing)} older lines aren't in this list, which holds the newest ${whole(page.lines.length)} found: search for a word, or pick a log group or a shorter time.`}
        </p>
      ) : null}
    </section>
  );
}

interface FoundProps {
  page: LinesPage;
  newLines: PageLine[];
}

function Found({ page, newLines }: FoundProps) {
  const [narrowed, setNarrowed] = useState<Narrowed>(ALL_LINES);
  useEffect(() => setNarrowed(ALL_LINES), [page]);
  const colours = useMemo(() => groupColours(page.groups.map((group) => group.name)), [page]);
  const isEmpty = !page.lines.length && !newLines.length;
  return (
    <>
      <VerdictPanel verdict={page.verdict} links={[]} />
      <Notes notes={page.notes} />
      <Strip page={page} />
      {isEmpty ? <Nothing>No lines to show: try a longer time, other words, or more log groups.</Nothing> : null}
      {page.totals.lines ? (
        <Histogram
          buckets={page.buckets}
          slice={narrowed.slice}
          onSlice={(slice) => setNarrowed({ ...narrowed, slice })}
        />
      ) : null}
      {isEmpty ? null : (
        <div class={COLUMNS}>
          <Timeline
            page={page}
            newLines={newLines}
            narrowed={narrowed}
            colours={colours}
            onAll={() => setNarrowed(ALL_LINES)}
          />
          <div class={SIDE}>
            <Problems
              problems={page.problems}
              picked={narrowed.problem}
              onPick={(problem) => setNarrowed({ ...narrowed, problem })}
            />
            <Groups page={page} colours={colours} />
          </div>
        </div>
      )}
      {isEmpty && page.groups.length ? <Groups page={page} colours={colours} /> : null}
    </>
  );
}

function waitingFor(search: LogsSearch): string {
  if (search.groups.length) return `Reading ${search.groups.length === 1 ? "the log group" : "the log groups"} picked…`;
  return "Finding the busiest log groups, then reading them side by side…";
}

export function LinesTab(props: { args: Record<string, string>; onRegion: (region: string) => void }) {
  const { args, onRegion } = props;
  const key = JSON.stringify(args);
  const search = useMemo(() => searchFromArgs(args, new Date()), [key]);
  const address = useMemo(() => linesAddress(search, new Date()), [search]);
  const read = useRead<LinesPage>(address);
  const [round, setRound] = useState(0);
  const followed = liveLinesAddress(search);
  const live = useLiveLines(followed, round, read.data?.read_at);
  const paused = usePaused(live.lines, (line) => line.id, round > 0, followed);
  const cameLive = useMemo(
    () => cameSince(read.data?.lines ?? [], live.lines, (line) => line.id).length,
    [read.data, live.lines],
  );
  const newLines = search.window.kind === "recent" ? paused.shown : [];
  const page = read.data;
  const [kinds, setKinds] = useState<LinesPage["kinds"]>([]);
  useEffect(() => {
    if (!page) return;
    onRegion(page.region);
    setKinds(page.kinds);
  }, [page]);
  useEffect(() => {
    if (search.window.kind !== "recent") setRound(0);
  }, [search]);
  const labels = new Map(page?.groups.map((group) => [group.name, group.label]));
  return (
    <>
      <SearchBar
        search={search}
        kinds={kinds}
        labels={labels}
        isReading={read.reading}
        isLive={round > 0}
        onSearch={(wanted) => {
          location.hash = linesPage(wanted);
        }}
        onLive={() => setRound(round ? 0 : 1)}
      />
      <div class="tw:flex tw:items-center tw:gap-3">
        {round ? (
          <LiveLine live={live} newLines={cameLive} paused={paused} onAgain={() => setRound(round + 1)} />
        ) : null}
        <span class="tw:ml-auto" />
        {page ? <span class={QUIET}>{`Read ${readAgo(page.read_at)} in ${page.seconds.toFixed(1)} s`}</span> : null}
        <button type="button" class={GHOST} disabled={read.reading} onClick={read.readAgain}>
          <Icon of={RotateCw} />
          {read.reading ? "Reading…" : "Read again"}
        </button>
      </div>
      {read.error ? <Trouble>{`Couldn't read the logs: ${read.error}`}</Trouble> : null}
      {!page && read.reading ? <Waiting service="cloudwatch_logs">{waitingFor(search)}</Waiting> : null}
      {page ? <Found page={page} newLines={newLines} /> : null}
    </>
  );
}
