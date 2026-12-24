/**
 * A log followed as it's written: the bar that stays in sight, the answer in a sentence kept up to date, what's
 * failing beside the list, and the list itself (its children), which holds still once it's scrolled into or a line in
 * it is opened. What's failing goes on being counted meanwhile.
 */

import type { ComponentChildren, RefObject } from "preact";
import { useState } from "preact/hooks";
import { boardVerdict, counted, type LiveBoard, lengthWords } from "../../lib/liveBoard";
import { GHOST, QUIET } from "../look";
import { BUTTON, VerdictPanel } from "../overview/Parts";
import { PauseButton, type Paused } from "../Pause";
import { ErrorsBeside } from "./ErrorsBeside";
import { LiveBar, LiveSearch, LiveState } from "./LiveBar";
import { useHoldOnScroll } from "./useHoldOnScroll";

/** What a live stream says about itself, whatever it follows. */
export interface LiveStream {
  /** Why it stopped by itself, '' while it follows. */
  ended: string;
  /** A read that failed, in words. */
  note: string;
  readAt: number;
}

interface LiveViewProps<T> {
  /** What the list shows, one of them: 'line' or 'run'. */
  noun: string;
  stream: LiveStream;
  board: LiveBoard;
  began: number;
  /** What's followed: '6 log groups, every 10 s'. */
  following: string;
  /** What couldn't be read or sent, in words, '' when it all was. */
  leftOut: string;
  knownWords: string;
  paused: Paused<T>;
  /** What holding it still holds, one of them, when that isn't `noun`. */
  heldNoun?: string;
  isError: (item: T) => boolean;
  search: string;
  onSearch: (words: string) => void;
  /** How many the list shows, of how many there are. */
  shown: number;
  all: number;
  picked: string;
  onPick: (shape: string) => void;
  /** Where the list's top is, for holding it once it's scrolled into. */
  listRef: RefObject<HTMLElement | null>;
  onStop: () => void;
  onAgain: () => void;
  /** More controls in the bar. */
  controls?: ComponentChildren;
  /** The chips over the list. */
  chips: ComponentChildren;
  children: ComponentChildren;
}

function foundWords(shown: number, all: number, noun: string): string {
  return shown === all ? counted(all, noun) : `${shown.toLocaleString("en-US")} of ${counted(all, noun)}`;
}

function verdictPick(board: LiveBoard): string {
  const [first] = board.problems;
  return first && first.state !== "quiet" ? first.shape : "";
}

function StreamTrouble({ stream, leftOut, onAgain }: { stream: LiveStream; leftOut: string; onAgain: () => void }) {
  if (!stream.ended && !stream.note && !leftOut) return null;
  return (
    <p class={`${QUIET} aa-lv-trouble tw:flex tw:items-center tw:gap-2.5 tw:m-0`} role="status">
      {[stream.ended, stream.note, leftOut].filter(Boolean).join(" ")}
      {stream.ended ? (
        <button type="button" class={GHOST} onClick={onAgain}>
          Go on following
        </button>
      ) : null}
    </p>
  );
}

export function LiveView<T>(props: LiveViewProps<T>) {
  const { noun, stream, board, paused, picked, onPick, leftOut } = props;
  const [startedAt] = useState(Date.now());
  const goOn = useHoldOnScroll(props.listRef, paused, !stream.ended);
  const verdict = boardVerdict({ board, noun, hasRead: stream.readAt > 0, isPartial: Boolean(leftOut) });
  const worst = verdictPick(board);
  return (
    <section class="aa-lv tw:flex tw:flex-col tw:gap-3.5" aria-label="Live">
      <LiveBar onStop={props.onStop}>
        <LiveState isPaused={paused.isPaused} ended={stream.ended} ran={lengthWords(Date.now() - startedAt)} />
        <LiveSearch
          words={props.search}
          hint={`Search the live ${noun}s: words, -word to leave out`}
          found={foundWords(props.shown, props.all, noun)}
          onWords={props.onSearch}
        />
        {props.controls}
        <PauseButton paused={{ ...paused, toggle: goOn }} noun={props.heldNoun ?? noun} isError={props.isError} />
      </LiveBar>
      <VerdictPanel verdict={verdict} links={[]}>
        {worst || picked ? (
          <button
            type="button"
            class={`${BUTTON} tw:font-sans tw:cursor-pointer`}
            onClick={() => onPick(picked ? "" : worst)}
          >
            {picked ? `Show every ${noun}` : `Show its ${noun}s`}
          </button>
        ) : null}
      </VerdictPanel>
      <StreamTrouble stream={stream} leftOut={leftOut} onAgain={props.onAgain} />
      <div class="tw:grid tw:grid-cols-[340px_minmax(0,1fr)] tw:gap-4.5 tw:items-start">
        <ErrorsBeside
          board={board}
          began={props.began}
          noun={noun}
          knownWords={props.knownWords}
          picked={picked}
          onPick={onPick}
        />
        <div class="tw:min-w-0">
          <div class="tw:flex tw:flex-wrap tw:items-center tw:gap-2 tw:mb-2.5">
            {props.chips}
            <span class={`${QUIET} aa-lv-following tw:ml-auto`}>{props.following}</span>
          </div>
          {props.children}
        </div>
      </div>
    </section>
  );
}
