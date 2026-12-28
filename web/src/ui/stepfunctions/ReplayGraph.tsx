/**
 * An execution's path on its state machine's graph, which it can be watched taking (lib/replay.ts): a token walks the
 * arrows it took and stays on each state for as long as it ran, long ones shortened, while the states light up as
 * they're reached. The graph is drawn again only when a state changes; each frame moves the tokens alone. Full screen
 * takes the replay's bar along, and shows the step picked beside the graph.
 */

import { useComputed } from "@preact/signals";
import type { ComponentChildren, RefObject } from "preact";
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
import { FULL_WINDOW, type FullScreen, useFullScreen } from "../useFullScreen";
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
const DETAIL =
  "aa-sfn-beside tw:min-w-0 tw:overflow-auto tw:py-3.5 tw:px-4.5 tw:border tw:border-line tw:rounded-xl tw:bg-surface";
const CHEERS = [
  [-26, -18],
  [-13, -30],
  [4, -34],
  [20, -26],
  [29, -10],
] as const;

function titleOf(view: ExecutionView): string {
  return `The path ${view.execution.name} took`;
}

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
  /** Picks a state; `isFull` while the graph has the whole window, where the step shows beside it. */
  onPick: (name: string, isFull: boolean) => void;
  /** The step picked, shown beside the graph while it has the whole window. */
  detail?: ComponentChildren;
  /** Counts how often it was asked to play from outside; 0 leaves it on how things ended. */
  asked?: number;
  /** The graph's height in CSS, as FlowGraph takes it. */
  height?: string;
}

interface StageProps {
  stage: RefObject<HTMLDivElement | null>;
  full: FullScreen;
  title: string;
  player?: ComponentChildren;
  detail: ComponentChildren;
  children: ComponentChildren;
}

/** The graph with the replay's bar over it; with the whole window, under its title and beside the step picked. */
function Stage({ stage, full, title, player, detail, children }: StageProps) {
  const isBeside = full.isFull && Boolean(detail);
  const room = full.isFull ? "tw:flex-1 tw:min-h-0 tw:grid-rows-[minmax(0,1fr)]" : "";
  return (
    <div ref={stage} class={`${full.isFull ? FULL_WINDOW : ""} tw:flex tw:flex-col tw:gap-2.5`}>
      {full.isFull ? <h2 class="tw:m-0 tw:text-[.92rem] tw:font-semibold">{title}</h2> : null}
      {player}
      <div class={`tw:grid tw:gap-4 ${room} ${isBeside ? "tw:grid-cols-[minmax(0,1fr)_440px]" : ""}`}>
        {children}
        {isBeside ? <div class={DETAIL}>{detail}</div> : null}
      </div>
    </div>
  );
}

function Replayed(props: ReplayGraphProps & { replay: Replay }) {
  const { replay, view, graph, picked, onPick, asked = 0, height, detail } = props;
  const head = usePlayhead(replay.length);
  const stage = useRef<HTMLDivElement>(null);
  const full = useFullScreen(stage);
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
    <Stage
      stage={stage}
      full={full}
      title={titleOf(view)}
      detail={detail}
      player={
        <Player
          head={head}
          label="Replay it"
          clockAt={(at) => `${secondsWords(replayedSeconds(replay, at))} of ${total}`}
          captionAt={(at) => captionAt(replay, at)}
          hint={`Watch the path it took: long stretches are shortened, the clock shows the real time.${left}`}
        />
      }
    >
      <FlowGraph
        layout={graph}
        marks={marks}
        picked={picked}
        onPick={(name) => onPick(name, full.isFull)}
        label={titleOf(view)}
        height={height}
        full={full}
        over={(zoom) => <Tokens replay={replay} head={head} zoom={zoom} />}
      />
    </Stage>
  );
}

function PathAlone({ view, graph, picked, onPick, height, detail }: ReplayGraphProps) {
  const stage = useRef<HTMLDivElement>(null);
  const full = useFullScreen(stage);
  return (
    <Stage stage={stage} full={full} title={titleOf(view)} detail={detail}>
      <FlowGraph
        layout={graph}
        marks={view.marks}
        picked={picked}
        onPick={(name) => onPick(name, full.isFull)}
        label={titleOf(view)}
        height={height}
        full={full}
      />
    </Stage>
  );
}

/** The graph with its replay, or on its own when no step of the execution was read. */
export function ReplayGraph(props: ReplayGraphProps) {
  const { view, graph } = props;
  const replay = useMemo(() => replayOf(view, graph), [view, graph]);
  if (replay) return <Replayed key={`${view.execution.arn}${view.read_at}`} {...props} replay={replay} />;
  return <PathAlone {...props} />;
}
