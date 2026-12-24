/**
 * What the watched things are writing, their log groups in one list: the last hour's newest lines with new ones put
 * above them as they come (the ones that say the same as one, held still once scrolled into), or, once a minute of the clock is picked, everything written in that minute.
 */

import { ArrowLeft, ArrowRight } from "lucide-preact";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { LinesPage, PageLine } from "../../api/logs";
import type { Tile } from "../../api/watch";
import { parseLineQuery } from "../../lib/lineQuery";
import { counted } from "../../lib/liveBoard";
import { groupColours, groupLinesPage, withNewLines } from "../../lib/logsPage";
import { clockAt, followedAddress, followedGroups, type LinesWanted, writtenAddress } from "../../lib/watch";
import { Icon } from "../Icon";
import { FoldedLines } from "../live/FoldedLines";
import { LiveBar, LiveSearch, LiveState } from "../live/LiveBar";
import { useHoldOnScroll } from "../live/useHoldOnScroll";
import { LineList } from "../logs/LineList";
import { type LiveLines, useLiveLines } from "../logs/useLiveLines";
import { GHOST, LOADING, QUIET } from "../look";
import { Trouble } from "../nim/Said";
import { PauseButton, usePaused } from "../Pause";
import { forgetReads, useRead } from "../useRead";

/** Lambda's own START, END and REPORT lines, which would be most of the list. */
const PLATFORM = "platform";
const LINES_AT_ONCE = 25;
const HEAD = [
  "aa-watch-lines-head tw:flex tw:flex-wrap tw:items-center tw:gap-2.5 tw:mt-7 tw:mb-2.5 tw:[&_h2]:m-0",
  "tw:[&_h2]:text-[1.05rem] tw:[&_h2]:font-semibold",
].join(" ");
const ON = "tw:bg-ink! tw:text-page! tw:border-ink!";

function groupsWords(count: number): string {
  return count === 1 ? "1 log group" : `${count} log groups together`;
}

/** What isn't in the list, in words: groups that didn't fit or couldn't be read, lines cut or left out. */
function leftOutWords(page: LinesPage | null, live: LiveLines | null, left: number, platform: number): string {
  const cut = (page?.totals.cut_short ?? 0) > 0 || (live?.cut ?? 0) > 0 || Boolean(live?.skipped);
  const unread = new Set([
    ...(page?.groups.filter((group) => group.problem).map((group) => group.name) ?? []),
    ...(live?.failed ?? []),
  ]);
  return [
    platform ? `${platform.toLocaleString("en-US")} of Lambda's own START, END and REPORT lines are left out.` : "",
    cut ? "There were more lines than were read: only the newest are here." : "",
    left ? `${left} more log groups aren't here: it follows 10 at a time, what's failing first.` : "",
    unread.size ? `Couldn't read ${[...unread].join(", ")}.` : "",
  ]
    .filter(Boolean)
    .join(" ");
}

interface FoundLinesProps {
  lines: PageLine[];
  groups: string[];
  empty: string;
  onPoint: (line: PageLine | null) => void;
}

function FoundLines({ lines, groups, empty, onPoint }: FoundLinesProps) {
  const [most, setMost] = useState(LINES_AT_ONCE);
  if (!lines.length) return <p class={QUIET}>{empty}</p>;
  return (
    <>
      <LineList lines={lines.slice(0, most)} words={[]} colours={groupColours(groups)} onPoint={onPoint} />
      {lines.length > most ? (
        <button type="button" class={`${GHOST} tw:mt-2.5`} onClick={() => setMost(most + LINES_AT_ONCE)}>
          {`Show more (${(lines.length - most).toLocaleString("en-US")} left)`}
        </button>
      ) : null}
    </>
  );
}

/** Reads the address afresh each time it's asked for: a minute ago's answer is old here. */
function useFreshRead(address: string) {
  useMemo(() => forgetReads(address), [address]);
  return useRead<LinesPage>(address);
}

interface WatchedLinesProps {
  tiles: Tile[];
  /** The minute picked, as the moment it starts, null for live. */
  picked: string | null;
  onLive: () => void;
  /** Told of the moment of the line pointed at. */
  onPoint: (moment: string | null) => void;
}

function Lines({ tiles, picked, onLive, onPoint }: WatchedLinesProps) {
  const [errorsOnly, setErrorsOnly] = useState(false);
  const [round, setRound] = useState(1);
  const { groups: found, left } = followedGroups(tiles);
  const key = [...found].sort().join(",");
  const groups = useMemo(() => key.split(","), [key]);
  const wanted: LinesWanted = { groups, errorsOnly, minute: picked };
  const read = useFreshRead(writtenAddress(wanted));
  const followed = followedAddress(wanted);
  const live = useLiveLines(followed, picked ? 0 : round);
  const head = useRef<HTMLElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [words, setWords] = useState("");
  const query = useMemo(() => parseLineQuery(words), [words]);
  useEffect(() => {
    if (picked) head.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [picked]);

  const written = read.data?.lines ?? [];
  const all = picked ? written : withNewLines(written, live.lines);
  const latest = useMemo(
    () => withNewLines(written, live.lines).filter((line) => line.level !== PLATFORM),
    [read.data, live.lines],
  );
  const paused = usePaused(latest, (line) => line.id, !picked, followed);
  const goOn = useHoldOnScroll(list, paused, !picked && !live.ended);
  const ofMinute = written.filter((line) => line.level !== PLATFORM);
  const shown = paused.shown.filter((line) => query.matches(`${line.label} ${line.message}`));
  const leftOut = leftOutWords(
    read.data,
    picked ? null : live,
    left,
    all.filter((line) => line.level === PLATFORM).length,
  );
  const when = picked ? `at ${clockAt(picked)}` : "in the last hour";
  return (
    <section class="aa-watch-lines" aria-label="What they're writing">
      <header ref={head} class={HEAD}>
        <h2>{picked ? `What they wrote ${when}` : "What they're writing"}</h2>
        {picked ? (
          <span class={QUIET}>{`That minute only, ${groupsWords(groups.length)}`}</span>
        ) : (
          <LiveState isPaused={paused.isPaused} ended={live.ended} ran={groupsWords(groups.length)} />
        )}
        <span class="tw:ml-auto" />
        {picked ? (
          <button type="button" class={GHOST} onClick={onLive}>
            <Icon of={ArrowLeft} /> Back to live
          </button>
        ) : null}
        {live.ended && !picked ? (
          <button type="button" class={GHOST} onClick={() => setRound(round + 1)}>
            Go on following
          </button>
        ) : null}
        <button
          type="button"
          class={`${GHOST}${errorsOnly ? ` ${ON}` : ""}`}
          aria-pressed={errorsOnly}
          onClick={() => setErrorsOnly(!errorsOnly)}
        >
          Errors only
        </button>
        <a class={GHOST} href={groupLinesPage(groups)}>
          Search them <Icon of={ArrowRight} />
        </a>
      </header>
      {read.error ? <Trouble>{`Couldn't read their logs: ${read.error}`}</Trouble> : null}
      {read.reading && !all.length ? (
        <p class={LOADING}>Reading their logs…</p>
      ) : read.error && !all.length ? null : picked ? (
        <FoundLines
          lines={ofMinute}
          groups={groups}
          empty={`${errorsOnly ? "No errors were" : "Nothing was"} written ${when}.`}
          onPoint={(line) => onPoint(line?.time ?? null)}
        />
      ) : (
        <>
          <LiveBar>
            <LiveSearch
              words={words}
              hint="Search what they're writing: words, -word to leave out"
              found={
                shown.length === paused.shown.length
                  ? counted(shown.length, "line")
                  : `${shown.length} of ${counted(paused.shown.length, "line")}`
              }
              onWords={setWords}
            />
            <PauseButton paused={{ ...paused, toggle: goOn }} noun="line" isError={(line) => line.level === "error"} />
          </LiveBar>
          <FoldedLines
            lines={shown}
            words={query.words}
            colours={groupColours(groups)}
            isFolding
            listRef={list}
            onOpen={paused.hold}
            onPoint={(line) => onPoint(line?.time ?? null)}
            empty={words ? "No line matches yet." : `${errorsOnly ? "No errors were" : "Nothing was"} written ${when}.`}
          />
          {live.note ? <p class="tw:text-bad tw:text-[.85rem]">{live.note}</p> : null}
        </>
      )}
      {leftOut ? <p class={`${QUIET} tw:mt-2`}>{leftOut}</p> : null}
    </section>
  );
}

/** The lines, or nothing when no watched thing writes a log the page can read. */
export function WatchedLines(props: WatchedLinesProps) {
  if (!followedGroups(props.tiles).groups.length) return null;
  return <Lines {...props} />;
}
