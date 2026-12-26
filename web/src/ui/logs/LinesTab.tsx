/**
 * The newest lines of every busy log group, together (`#/cloudwatch_logs/lines`): the search, what the lines say as one
 * sentence, when it went wrong (a lane for each error on one clock), the fields and log groups to narrow it by, and the
 * lines themselves, or the kinds of line they come down to. Live puts new lines above them as they're written.
 */

import { RotateCw, X } from "lucide-preact";
import { useEffect, useMemo, useState } from "preact/hooks";
import type { EarlierPage, LinesPage, LogsNote, PageLine, SearchedGroup } from "../../api/logs";
import { Prose } from "../../blocks/actions";
import { readAgo } from "../../lib/ago";
import { cameSince, leftOutWords } from "../../lib/following";
import {
  ALL_LINES,
  earlierAddress,
  groupColours,
  groupLinesPage,
  isPicked,
  LINES_SHOWN,
  type LogsSearch,
  linesAddress,
  linesPage,
  linesShown,
  lineTime,
  liveLinesAddress,
  type Narrowed,
  PLATFORM,
  readMarks,
  searchFromArgs,
  toggleGroup as toggled,
  withNewLines,
  withTerm,
} from "../../lib/logsPage";
import { foundIn } from "../../lib/logsStory";
import { asksOf } from "../../lib/nimAnswers";
import { Icon } from "../Icon";
import { B_NOTE, CHIP, GHOST, OV_ENTER, OV_PANEL, OV_PANEL_HEAD, QUIET, SEG } from "../look";
import { Nothing, Trouble } from "../nim/Said";
import { VerdictPanel, whole } from "../overview/Parts";
import { PauseButton, type Paused, usePaused } from "../Pause";
import { Waiting } from "../scenes/Scene";
import { useRead } from "../useRead";
import { Facets } from "./Facets";
import { GroupDot, LineList } from "./LineList";
import { Patterns } from "./Patterns";
import { SearchBar } from "./SearchBar";
import { Story } from "./Story";
import { type LiveLines, useLiveLines } from "./useLiveLines";

const COLUMNS = "tw:grid tw:grid-cols-[minmax(0,1fr)_minmax(260px,310px)] tw:gap-4.5 tw:items-start";
const SIDE = "tw:flex tw:flex-col tw:gap-4.5 tw:min-w-0";
const ROWS = "tw:m-0 tw:p-0 tw:list-none tw:[&_>_li+li]:border-t tw:[&_>_li+li]:border-t-line";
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

/** How many lines are narrowed to in all, for when the page holds only the newest of them. */
function foundThere(page: LinesPage, narrowed: Narrowed): number {
  const { pattern, slice, hidden, hidesPlatform } = narrowed;
  if (pattern !== null) {
    const picked = [...page.problems, ...page.patterns].find((each) => each.key === pattern);
    return slice ? 0 : (picked?.count ?? 0);
  }
  if (hidden.length || hidesPlatform) return 0;
  return slice ? foundIn(page.buckets, slice).lines : page.totals.lines;
}

type View = "lines" | "kinds";

interface WorkbenchProps {
  page: LinesPage;
  newLines: PageLine[];
  narrowed: Narrowed;
  colours: Map<string, number>;
  onNarrow: (narrowed: Narrowed) => void;
  onTerm: (name: string, value: string, isOut?: boolean) => void;
}

/** What's narrowed to, each with a way out. */
function NarrowedTo({ page, narrowed, onNarrow }: Pick<WorkbenchProps, "page" | "narrowed" | "onNarrow">) {
  const { pattern, hidden, hidesPlatform } = narrowed;
  const picked = [...page.problems, ...page.patterns].find((each) => each.key === pattern);
  const platform = page.patterns.filter((each) => each.level === PLATFORM).reduce((sum, each) => sum + each.count, 0);
  return (
    <>
      {picked ? (
        <button
          type="button"
          class={`${CHIP} aa-on tw:min-w-0 tw:max-w-[420px]`}
          title={`Only: ${picked.headline}`}
          onClick={() => onNarrow({ ...narrowed, pattern: null })}
        >
          <span class="tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap">{picked.headline}</span>
          <Icon of={X} />
        </button>
      ) : null}
      {platform && !picked ? (
        <button
          type="button"
          class={`${CHIP}${hidesPlatform ? " aa-on" : ""}`}
          aria-pressed={hidesPlatform}
          title={`Leave out the ${whole(platform)} START, END and REPORT lines Lambda writes about each run`}
          onClick={() => onNarrow({ ...narrowed, hidesPlatform: !hidesPlatform })}
        >
          Hide START, END, REPORT
        </button>
      ) : null}
      {hidden.length && !picked ? (
        <button type="button" class={`${CHIP} aa-on`} onClick={() => onNarrow({ ...narrowed, hidden: [] })}>
          {`${hidden.length} ${hidden.length === 1 ? "kind" : "kinds"} hidden`}
          <Icon of={X} />
        </button>
      ) : null}
    </>
  );
}

function Lines({ page, newLines, narrowed, colours, onNarrow, onTerm }: WorkbenchProps) {
  const [most, setMost] = useState(LINES_SHOWN);
  const held = useMemo(() => [...page.lines, ...page.older], [page]);
  const candidates = isPicked(narrowed) ? held : withNewLines(page.lines, newLines);
  const lines = linesShown(candidates, narrowed);
  const missing = foundThere(page, narrowed) - lines.length;
  const marks = useMemo(() => readMarks(page.groups), [page]);
  if (!lines.length) return <Nothing>None of the lines here are left: show some of the hidden ones again.</Nothing>;
  return (
    <>
      <LineList
        lines={lines.slice(0, most)}
        words={page.words}
        colours={colours}
        marks={narrowed.pattern === null ? marks : []}
        onTerm={onTerm}
        onHide={(pattern) => onNarrow({ ...narrowed, pattern: null, hidden: toggled(narrowed.hidden, pattern) })}
      />
      {lines.length > most ? (
        <button type="button" class={`${GHOST} tw:mt-2.5`} onClick={() => setMost(most + LINES_SHOWN)}>
          {`Show more (${whole(lines.length - most)} left)`}
        </button>
      ) : null}
      {missing > 0 ? (
        <p class={`${QUIET} tw:mt-2`}>
          {`${whole(missing)} more were found that aren't in this list. Drag across the chart and read only that time, search for a word, or pick a log group.`}
        </p>
      ) : null}
    </>
  );
}

function Workbench(props: WorkbenchProps) {
  const { page, narrowed, onNarrow } = props;
  const [view, setView] = useState<View>("lines");
  const views: [View, string][] = [
    ["lines", "Lines"],
    ["kinds", `Kinds of line (${whole(page.patterns_there)})`],
  ];
  return (
    <section aria-label="The lines" class="tw:min-w-0">
      <div class="tw:flex tw:flex-wrap tw:items-center tw:gap-2 tw:mb-2.5">
        <fieldset class={SEG} aria-label="Show">
          {views.map(([key, label]) => (
            <button
              key={key}
              type="button"
              class={view === key ? "aa-on" : ""}
              aria-pressed={view === key}
              onClick={() => setView(key)}
            >
              {label}
            </button>
          ))}
        </fieldset>
        {view === "lines" ? <NarrowedTo page={page} narrowed={narrowed} onNarrow={onNarrow} /> : null}
        {isPicked(narrowed) && view === "lines" ? (
          <button type="button" class={GHOST} onClick={() => onNarrow({ ...narrowed, pattern: null, slice: null })}>
            Show them all
          </button>
        ) : null}
      </div>
      {view === "lines" ? (
        <Lines key={`${narrowed.pattern}`} {...props} />
      ) : (
        <Patterns
          page={page}
          hidden={narrowed.hidden}
          onPick={(pattern) => {
            onNarrow({ ...narrowed, pattern });
            setView("lines");
          }}
          onHide={(pattern) => onNarrow({ ...narrowed, hidden: toggled(narrowed.hidden, pattern) })}
        />
      )}
    </section>
  );
}

interface FoundProps {
  page: LinesPage;
  newLines: PageLine[];
  search: LogsSearch;
  onSearch: (search: LogsSearch) => void;
}

function Found({ page, newLines, search, onSearch }: FoundProps) {
  const [narrowed, setNarrowed] = useState<Narrowed>(ALL_LINES);
  useEffect(() => setNarrowed(ALL_LINES), [page]);
  const colours = useMemo(() => groupColours(page.groups.map((group) => group.name)), [page]);
  const earlier = useRead<EarlierPage>(page.problems.length ? earlierAddress(search, page) : null);
  const isEmpty = !page.lines.length && !newLines.length;
  const onTerm = (name: string, value: string, isOut = false) =>
    onSearch({ ...search, words: withTerm(search.words, name, value, { isOut }) });
  return (
    <>
      <VerdictPanel verdict={page.verdict} asks={asksOf(page.answers)} links={[]} />
      <Notes notes={page.notes} />
      {isEmpty ? <p class={QUIET}>Try a longer time, other words, or more log groups.</p> : null}
      {page.totals.lines ? (
        <Story
          page={page}
          earlier={earlier.data}
          endsNow={search.window.kind === "recent" && !search.zoom}
          narrowed={narrowed}
          onNarrow={setNarrowed}
          onZoom={(zoom) => onSearch({ ...search, zoom })}
        />
      ) : null}
      {isEmpty ? null : (
        <div class={COLUMNS}>
          <Workbench
            page={page}
            newLines={newLines}
            narrowed={narrowed}
            colours={colours}
            onNarrow={setNarrowed}
            onTerm={onTerm}
          />
          <div class={SIDE}>
            <Facets facets={page.facets} onTerm={onTerm} />
            <Groups page={page} colours={colours} />
          </div>
        </div>
      )}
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
  const newLines = search.window.kind === "recent" && !search.zoom ? paused.shown : [];
  const page = read.data;
  const [kinds, setKinds] = useState<LinesPage["kinds"]>([]);
  useEffect(() => {
    if (!page) return;
    onRegion(page.region);
    setKinds(page.kinds);
  }, [page]);
  useEffect(() => {
    if (search.window.kind !== "recent" || search.zoom) setRound(0);
  }, [search]);
  const open = (wanted: LogsSearch) => {
    location.hash = linesPage(wanted);
  };
  const labels = new Map(page?.groups.map((group) => [group.name, group.label]));
  return (
    <>
      <SearchBar
        search={search}
        kinds={kinds}
        labels={labels}
        isReading={read.reading}
        isLive={round > 0}
        onSearch={open}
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
      {page ? <Found page={page} newLines={newLines} search={search} onSearch={open} /> : null}
    </>
  );
}
