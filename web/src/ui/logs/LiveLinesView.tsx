/** Live over many log groups: the lines read before it began with the ones that come, and what's failing in them. */

import { useMemo, useRef, useState } from "preact/hooks";
import type { LinesPage } from "../../api/logs";
import { leftOutWords } from "../../lib/following";
import { parseLineQuery } from "../../lib/lineQuery";
import { counted, isPlatform, keepsLiveLine, lineHappenings, liveBoard, withHappenings } from "../../lib/liveBoard";
import { groupColours, type LogsSearch, lineTime, withNewLines } from "../../lib/logsPage";
import { FoldedLines } from "../live/FoldedLines";
import { LiveView } from "../live/LiveView";
import { ToggleChip } from "../live/ToggleChip";
import { usePaused } from "../Pause";
import type { LiveLines } from "./useLiveLines";

/** How far back what was read before Live is complete, in ms. */
function completeFrom(page: LinesPage): number {
  const oldest = page.lines[page.lines.length - 1];
  const isWhole = page.lines.length >= page.totals.lines;
  const reaches = page.groups.map((group) => Date.parse(group.covered_from ?? page.start));
  return Math.max(Date.parse(page.start), ...reaches, isWhole || !oldest ? 0 : Date.parse(oldest.time));
}

/**
 * What an error is compared with to be called new: the time read before Live began, and the log groups whose read
 * didn't get that far back.
 */
function knownWords(page: LinesPage): string {
  const at = (iso: string) => lineTime(iso, new Date());
  const short = page.groups.filter(
    (group) => group.covered_from && Date.parse(group.covered_from) > Date.parse(page.start),
  );
  const but = short.map((group) => `${group.label} back to ${at(group.covered_from ?? "")}`);
  const exception = but.length ? `, but ${but.join(", ")} only` : "";
  return `New means not among the lines read before Live began, since ${at(page.start)}${exception}.`;
}

function followingWords(live: LiveLines, search: LogsSearch): string {
  if (!live.groups.length) return "Finding its log groups…";
  const every = live.start ? `, every ${live.start.every} s` : "";
  const words = search.words ? ` matching ${search.words}` : "";
  return `Following ${counted(live.groups.length, "log group")}${words}${every}`;
}

function leftOutOf(live: LiveLines): string {
  const failed = live.failed.length ? `Couldn't read ${live.failed.join(", ")}.` : "";
  return [leftOutWords(live.cut, live.skipped, "line"), failed].filter(Boolean).join(" ");
}

interface LiveLinesViewProps {
  page: LinesPage;
  live: LiveLines;
  search: LogsSearch;
  onStop: () => void;
  onAgain: () => void;
}

export function LiveLinesView({ page, live, search, onStop, onAgain }: LiveLinesViewProps) {
  const [words, setWords] = useState("");
  const [picked, setPicked] = useState("");
  const [errorsOnly, setErrorsOnly] = useState(false);
  const [isFolding, setFolding] = useState(true);
  const [showsPlatform, setShowsPlatform] = useState(false);
  const list = useRef<HTMLDivElement>(null);

  const began = Date.parse(page.read_at);
  const now = live.serverTime || began;
  const board = useMemo(() => {
    const happenings = withHappenings(lineHappenings(page.lines), live.happenings, now);
    return liveBoard({ happenings, known: new Set(page.known_errors), now, from: completeFrom(page) });
  }, [page, live.happenings, now]);
  const latest = useMemo(() => withNewLines(page.lines, live.lines), [page, live.lines]);
  const paused = usePaused(latest, (line) => line.id, true, page.read_at);
  const query = useMemo(() => parseLineQuery(words), [words]);
  const lines = useMemo(
    () =>
      paused.shown.filter((line) => keepsLiveLine(line, { matches: query.matches, errorsOnly, picked, showsPlatform })),
    [paused.shown, query, errorsOnly, picked, showsPlatform],
  );
  const colours = useMemo(() => groupColours(page.groups.map((group) => group.name)), [page]);
  const hasPlatform = paused.shown.some(isPlatform);
  return (
    <LiveView
      noun="line"
      stream={live}
      board={board}
      began={began}
      following={followingWords(live, search)}
      leftOut={leftOutOf(live)}
      knownWords={knownWords(page)}
      paused={paused}
      isError={(line) => line.level === "error"}
      search={words}
      onSearch={setWords}
      shown={lines.length}
      all={paused.shown.length}
      picked={picked}
      onPick={setPicked}
      listRef={list}
      onStop={onStop}
      onAgain={onAgain}
      chips={
        <>
          <ToggleChip label="Errors only" isOn={errorsOnly} onToggle={() => setErrorsOnly(!errorsOnly)} />
          <ToggleChip label="Fold repeats" isOn={isFolding} onToggle={() => setFolding(!isFolding)} />
          {hasPlatform ? (
            <ToggleChip
              label="START and REPORT lines"
              title="The lines Lambda writes about each run itself"
              isOn={showsPlatform}
              onToggle={() => setShowsPlatform(!showsPlatform)}
            />
          ) : null}
        </>
      }
    >
      <FoldedLines
        lines={lines}
        words={query.words}
        colours={colours}
        isFolding={isFolding}
        listRef={list}
        onOpen={paused.hold}
        empty="No line matches yet. New ones that do show up here."
      />
    </LiveView>
  );
}
