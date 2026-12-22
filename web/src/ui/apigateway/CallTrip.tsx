/**
 * The trip one call made (lib/callTrip.ts), to watch: a dot goes from the caller through API Gateway to the backend,
 * stays at each for as long as it took there, and comes back in the colour of its status. A call that ran into the
 * time limit leaves its dot at the backend, still working, while API Gateway answers without it.
 */

import { useMemo } from "preact/hooks";
import type { ListedCall } from "../../api/apiTabs";
import { msWords } from "../../lib/apiPage";
import { callTrip, dotsAt, type CallTrip as Trip, tripCaption, tripMs } from "../../lib/callTrip";
import type { Mood } from "../../lib/nim";
import { NimToken } from "../nim/Token";
import { Player } from "../replay/Player";
import { type Playhead, usePlayhead } from "../replay/usePlayhead";
import { prefersStillness } from "../stillness";

const PERCENT = 100;
const NIM_SIZE = 28;
const FACES: Record<string, Mood> = { ok: "cheering", warn: "worried", bad: "flopped" };
const TRACK = [
  "aa-trip tw:relative tw:grid tw:grid-flow-col tw:auto-cols-fr tw:mt-3 tw:mb-2 tw:pt-7 tw:rounded-lg tw:bg-paper",
  "tw:overflow-hidden",
].join(" ");
const STATION = [
  "aa-trip-station tw:relative tw:flex tw:flex-col tw:items-center tw:gap-1.5 tw:pb-2 tw:px-1 tw:min-w-0",
  "tw:text-[.68rem] tw:text-muted tw:text-center",
].join(" ");
const POST = [
  "tw:relative tw:z-1 tw:w-3 tw:h-3 tw:rounded-full tw:border-2 tw:border-line-2 tw:bg-surface",
  "tw:[.aa-trip-station.aa-on_&]:border-accent",
].join(" ");
const LINE = "tw:absolute tw:top-[5px] tw:right-1/2 tw:w-full tw:h-0.5 tw:bg-line-2";

function Dots({ trip, head }: { trip: Trip; head: Playhead }) {
  if (!head.hasBegun.value) return null;
  const width = PERCENT / trip.stations.length;
  return (
    <div class={`tw:absolute tw:inset-0${head.isPlaying.value ? "" : " aa-paused"}`} aria-hidden="true">
      {dotsAt(trip, head.at.value, !prefersStillness()).map((dot) => (
        <span key={dot.key} class="aa-trip-lane" style={{ width: `${width}%`, translate: `${dot.place * PERCENT}% 0` }}>
          <b class={`${dot.isWorking ? "aa-mood-work" : ""}${dot.tone ? ` aa-tone-${dot.tone}` : ""}`}>
            <NimToken mood={dot.isWorking ? "working" : (FACES[dot.tone] ?? "")} size={NIM_SIZE} />
          </b>
        </span>
      ))}
    </div>
  );
}

function Track({ trip }: { trip: Trip }) {
  const head = usePlayhead(trip.length);
  const total = msWords(tripMs(trip, trip.length));
  return (
    <>
      <div class={TRACK}>
        <Dots trip={trip} head={head} />
        {trip.stations.map((station, index) => (
          <span key={station.key} class={STATION}>
            {index ? <i class={LINE} /> : null}
            <i class={POST} />
            <span class="tw:max-w-full tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap" title={station.label}>
              {station.label}
            </span>
          </span>
        ))}
      </div>
      <Player
        head={head}
        label="Replay the call"
        clockAt={(at) => `${msWords(Math.round(tripMs(trip, at)))} of ${total}`}
        captionAt={(at) => tripCaption(trip, at)}
        hint="Watch where its time went, long waits shortened."
      />
    </>
  );
}

/** The call's trip, or nothing when its log line doesn't say how long it took. */
export function CallTrip({ call }: { call: ListedCall }) {
  const trip = useMemo(() => callTrip(call), [call]);
  return trip ? <Track key={call.request_id || call.time} trip={trip} /> : null;
}
