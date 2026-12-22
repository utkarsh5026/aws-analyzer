/**
 * The bar under a replay: play, pause or play again, a slider to drag it back and forth, the real time it's at, and
 * what's happening then in one line. While it plays the bar is drawn again a few times a second, not on every frame.
 */

import { useComputed } from "@preact/signals";
import { Pause, Play, RotateCcw } from "lucide-preact";
import { Icon } from "../Icon";
import { GHOST } from "../look";
import type { Playhead } from "./usePlayhead";

const BAR = "aa-player tw:flex tw:items-center tw:gap-3 tw:flex-wrap tw:text-[.82rem]";
const SLIDER = "aa-player-slider tw:flex-1 tw:min-w-[120px] tw:h-4 tw:cursor-pointer tw:accent-accent";
const CLOCK = "aa-player-clock tw:text-muted tw:whitespace-nowrap tw:[font-variant-numeric:tabular-nums]";
const CAPTION = "aa-player-says tw:m-0 tw:w-full tw:min-h-[1.5em] tw:text-ink tw:[overflow-wrap:anywhere]";

/** How often the bar moves while a replay plays, in milliseconds. */
const BAR_EVERY = 100;
const SLIDER_STEP = 10;

export interface PlayerProps {
  head: Playhead;
  /** What the button says before it's played: 'Replay this execution'. */
  label: string;
  /** The real time at a moment: '2.4 s of 6.1 s'. */
  clockAt: (at: number) => string;
  captionAt: (at: number) => string;
  /** Said until it's first played. */
  hint: string;
}

function buttonFace(head: Playhead, label: string, at: number) {
  if (head.isPlaying.value) return { icon: Pause, words: "Pause" };
  if (!head.hasBegun.value) return { icon: Play, words: label };
  return at >= head.length ? { icon: RotateCcw, words: "Play again" } : { icon: Play, words: "Play" };
}

export function Player({ head, label, clockAt, captionAt, hint }: PlayerProps) {
  const at = useComputed(() =>
    head.isPlaying.value ? Math.floor(head.at.value / BAR_EVERY) * BAR_EVERY : head.at.value,
  ).value;
  const { icon, words } = buttonFace(head, label, at);
  const hasBegun = head.hasBegun.value;
  return (
    <div class={BAR}>
      <button
        type="button"
        class={`${GHOST} aa-player-button`}
        onClick={() => (head.isPlaying.peek() ? head.pause() : head.play())}
      >
        <Icon of={icon} size={13} />
        {words}
      </button>
      <input
        type="range"
        class={SLIDER}
        min={0}
        max={Math.ceil(head.length / SLIDER_STEP) * SLIDER_STEP}
        step={SLIDER_STEP}
        value={hasBegun ? Math.round(at) : Math.round(head.length)}
        aria-label="Where the replay is"
        aria-valuetext={clockAt(hasBegun ? at : head.length)}
        onInput={(event) => head.seek(Number(event.currentTarget.value))}
      />
      <span class={CLOCK}>{clockAt(hasBegun ? at : head.length)}</span>
      <p class={CAPTION}>{hasBegun ? captionAt(at) : <span class="tw:text-muted">{hint}</span>}</p>
    </div>
  );
}
