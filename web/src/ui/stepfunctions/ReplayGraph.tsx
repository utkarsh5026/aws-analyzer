/**
 * An execution's path on its state machine's graph, which it can be watched taking (lib/replay.ts): a token walks the
 * arrows it took and stays on each state for as long as it ran, long ones shortened, while the states light up as
 * they're reached. The graph is drawn again only when a state changes; each frame moves the tokens alone.
 */

import { useComputed } from "@preact/signals";
import { useEffect, useMemo, useRef } from "preact/hooks";
import type { ExecutionView, FlowLayout } from "../../api/stepfunctions";
import { secondsWords } from "../../lib/machinePage";
import type { Mood } from "../../lib/nim";
import {
  beatAt,
  captionAt,
  marksAt,
  type Replay,
  replayedSeconds,
  replayOf,
  type Token,
  tokensAt,
} from "../../lib/replay";
import { NimToken } from "../nim/Token";
import { Player } from "../replay/Player";
import { type Playhead, usePlayhead } from "../replay/usePlayhead";
import { prefersStillness } from "../stillness";
import { FlowGraph } from "./FlowGraph";

/** Nim's box round a token, which its cloud doesn't fill. */
const WITH_ROOM = 1.25;
const FACES: Record<Token["mood"], Mood> = {
  go: "",
  work: "working",
  sleep: "napping",
  wait: "waiting",
  stumble: "flopped",
  fallen: "flopped",
  cheer: "cheering",
};
const TOKEN_SIZE = 24;
const LARGEST_TOKEN = 44;
const CHEERS = [
  [-26, -18],
  [-13, -30],
  [4, -34],
  [20, -26],
  [29, -10],
] as const;

function Cheers() {
  return CHEERS.map(([x, y]) => (
    <i key={`${x}.${y}`} class="aa-rp-spark" style={{ "--aa-go-x": `${x}px`, "--aa-go-y": `${y}px` }} />
  ));
}

function Tokens({ replay, head, zoom }: { replay: Replay; head: Playhead; zoom: number }) {
  if (!head.hasBegun.value) return null;
  const size = Math.min(LARGEST_TOKEN, Math.max(TOKEN_SIZE, TOKEN_SIZE / zoom));
  return (
    <div class={head.isPlaying.value ? "" : "aa-paused"} style={{ "--aa-size": `${size}px` }}>
      {tokensAt(replay, head.at.value, !prefersStillness()).map((token) => (
        <span key={token.key} class="aa-rp-token" style={{ translate: `${token.x}px ${token.y}px` }}>
          <b class={`aa-mood-${token.mood}`}>
            <NimToken mood={FACES[token.mood]} size={size * WITH_ROOM} />
          </b>
          {token.mood === "cheer" ? <Cheers /> : null}
        </span>
      ))}
    </div>
  );
}

interface ReplayGraphProps {
  view: ExecutionView;
  graph: FlowLayout;
  picked: string;
  onPick: (name: string) => void;
  /** Counts how often it was asked to play from outside; 0 leaves it on how things ended. */
  asked?: number;
  /** The graph's height in CSS, as FlowGraph takes it. */
  height?: string;
}

function Replayed({ replay, view, graph, picked, onPick, asked = 0, height }: ReplayGraphProps & { replay: Replay }) {
  const head = usePlayhead(replay.length);
  const stage = useRef<HTMLDivElement>(null);
  const beat = useComputed(() => (head.hasBegun.value ? beatAt(replay, head.at.value) : replay.beats.length)).value;
  const marks = useMemo(
    () =>
      beat >= replay.beats.length ? view.marks : marksAt(replay, view.marks, beat ? (replay.beats[beat - 1] ?? 0) : -1),
    [replay, view.marks, beat],
  );
  useEffect(() => {
    if (!asked) return;
    stage.current?.scrollIntoView({ block: "center", behavior: prefersStillness() ? "auto" : "smooth" });
    head.replay();
  }, [asked]);
  const total = secondsWords(view.marks.seconds);
  const left = replay.leftOut
    ? ` Its first ${view.steps.length - replay.leftOut + view.steps_left_out} steps are replayed.`
    : "";
  return (
    <div ref={stage} class="tw:flex tw:flex-col tw:gap-2.5">
      <Player
        head={head}
        label="Replay it"
        clockAt={(at) => `${secondsWords(replayedSeconds(replay, at))} of ${total}`}
        captionAt={(at) => captionAt(replay, at)}
        hint={`Watch the path it took: long stretches are shortened, the clock shows the real time.${left}`}
      />
      <FlowGraph
        layout={graph}
        marks={marks}
        picked={picked}
        onPick={onPick}
        label={`The path ${view.execution.name} took`}
        height={height}
        over={(zoom) => <Tokens replay={replay} head={head} zoom={zoom} />}
      />
    </div>
  );
}

/** The graph with its replay, or on its own when no step of the execution was read. */
export function ReplayGraph(props: ReplayGraphProps) {
  const { view, graph, picked, onPick, height } = props;
  const replay = useMemo(() => replayOf(view, graph), [view, graph]);
  if (replay) return <Replayed key={`${view.execution.arn}${view.read_at}`} {...props} replay={replay} />;
  return (
    <FlowGraph
      layout={graph}
      marks={view.marks}
      picked={picked}
      onPick={onPick}
      label={`The path ${view.execution.name} took`}
      height={height}
    />
  );
}
