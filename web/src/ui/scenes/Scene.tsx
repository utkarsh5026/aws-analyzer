/**
 * A service's own small animation, with Nim the mascot (ui/nim/Nim.tsx) doing what the service does: diving into a
 * bucket for S3, waking functions for Lambda, hopping through a workflow for Step Functions (drawings.tsx). It plays
 * for as long as the service is being read, a few rounds where it only greets (a service's page, Home), and again when
 * it's pointed at; a click makes it jump. Given a mood, it's Nim alone with the weather of what the page found
 * (lib/nim.ts). Under reduced motion it's a still picture. It says nothing the words beside it don't, so screen
 * readers skip it. With the mascot off there are no scenes: a wait turns a ring and says what's being read.
 */

import type { ComponentChildren } from "preact";
import { useEffect, useState } from "preact/hooks";
import type { Mood } from "../../lib/nim";
import { mascotShown } from "../../state";
import { QUIET, SHINE } from "../look";
import { MoodIcon } from "../nim/MoodIcon";
import { Nim } from "../nim/Nim";
import { prefersStillness } from "../stillness";
import { DRAWINGS, type Drawing, type Piece } from "./drawings";

const POKE_SPARKS = [
  [-62, -32],
  [-32, -52],
  [0, -60],
  [32, -52],
  [62, -32],
  [70, 14],
  [-70, 14],
] as const;
const JUMP: Keyframe[] = [
  { scale: "1 1", translate: "0 0" },
  { scale: "1.08 .88", translate: "0 0", offset: 0.18 },
  { scale: ".95 1.08", translate: "0 -14px", offset: 0.45 },
  { scale: "1.06 .92", translate: "0 0", offset: 0.75 },
  { scale: "1 1", translate: "0 0" },
];
const JUMP_MS = 520;
const LEAD_SIZE = 58;
const MOOD_SIZE = 94;
const WORTH_A_SCENE_MS = 250;
const LONG_WAIT_MS = 12_000;
const PIECE_NAME = /^(\S+)(.*)$/;

function pieceClass(name: string): string {
  return name.replace(PIECE_NAME, "aa-sc-$1$2");
}

function pieceStyle(piece: Piece): Record<string, string> {
  const style: Record<string, string> = {
    left: `${piece.left}px`,
    top: `${piece.top}px`,
    "--aa-wait": `${piece.delay ?? 0}s`,
    "--aa-go-x": `${piece.goX ?? 0}px`,
    "--aa-go-y": `${piece.goY ?? 0}px`,
    "--aa-turn": `${piece.turn ?? 0}deg`,
  };
  if (piece.width) style.width = `${piece.width}px`;
  return style;
}

function Layer({ children, isFront = false }: { children: ComponentChildren; isFront?: boolean }) {
  return (
    <svg
      class={isFront ? "aa-sc-front" : "aa-sc-behind"}
      viewBox="0 0 200 110"
      width="200"
      height="110"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

/** The sparks a poked scene throws, a new set for each poke. */
function PokeSparks() {
  return POKE_SPARKS.map(([x, y]) => (
    <i key={`${x}.${y}`} class="aa-sc-poke" style={{ "--aa-go-x": `${x}px`, "--aa-go-y": `${y}px` }} />
  ));
}

/** The service's scene: what's behind, Nim and what it carries, the pieces it handles, and what's in front. */
function Stage({ drawing }: { drawing: Drawing }) {
  const { left, top, carries } = drawing.nim;
  return (
    <>
      <Layer>{drawing.behind}</Layer>
      {drawing.pieces.map((piece, index) => (
        <span key={index} class={pieceClass(piece.name)} style={pieceStyle(piece)}>
          {piece.text}
        </span>
      ))}
      <span class="aa-sc-lead" style={{ left: `${left}px`, top: `${top}px` }}>
        {carries ? <i class={`aa-sc-${carries}`} /> : null}
        <Nim size={LEAD_SIZE} />
      </span>
      {drawing.front ? <Layer isFront>{drawing.front}</Layer> : null}
    </>
  );
}

interface SceneProps {
  /** The service's key in the catalog. */
  service: string;
  /** Whether it plays until it's taken away (something is being read), rather than a few rounds. */
  isWorking?: boolean;
  /** How things went, for Nim to show instead of the service's own scene. */
  mood?: Mood;
}

/** The service's scene, or nothing for a service that has none or with the mascot off. */
export function Scene({ service, isWorking = false, mood = "" }: SceneProps) {
  const [pokes, setPokes] = useState(0);
  const drawing = DRAWINGS[service];
  if (!drawing || !mascotShown.value) return null;
  const poke = (event: PointerEvent) => {
    if (prefersStillness() || !(event.currentTarget instanceof HTMLElement)) return;
    event.currentTarget.animate(JUMP, { duration: JUMP_MS, easing: "ease-out" });
    setPokes(pokes + 1);
  };
  return (
    <div
      class={`aa-scene aa-scene-${service}${isWorking ? " aa-working" : ""}${mood ? " aa-moody" : ""}`}
      aria-hidden="true"
      onPointerDown={poke}
    >
      {mood ? <Nim key={mood} mood={mood} size={MOOD_SIZE} /> : <Stage drawing={drawing} />}
      {pokes ? <PokeSparks key={`poke-${pokes}`} /> : null}
    </div>
  );
}

type Stretch = "short" | "worth a scene" | "long";

/** How long something has been waited for: a moment, long enough to draw a scene, or long enough to say so. */
function useStretch(): Stretch {
  const [stretch, setStretch] = useState<Stretch>("short");
  useEffect(() => {
    const scene = window.setTimeout(() => setStretch("worth a scene"), WORTH_A_SCENE_MS);
    const long = window.setTimeout(() => setStretch("long"), LONG_WAIT_MS);
    return () => {
      window.clearTimeout(scene);
      window.clearTimeout(long);
    };
  }, []);
  return stretch;
}

/** What's drawn over a wait's words: the service's scene, or an icon in its place, once there's been time for one. */
function WaitPicture({ service, stretch }: { service: string; stretch: Stretch }) {
  const isLong = stretch === "long";
  if (!mascotShown.value) {
    return <div class="tw:h-11">{stretch === "short" ? null : <MoodIcon mood={isLong ? "waiting" : "working"} />}</div>;
  }
  return (
    <div class="tw:h-[110px]">
      {stretch === "short" ? null : <Scene key={stretch} service={service} isWorking mood={isLong ? "waiting" : ""} />}
    </div>
  );
}

/**
 * What a page shows while it reads a service: the service's scene at work, and what's being read in words. The scene
 * comes after a moment, its room kept, so a read that's done at once never builds one; a read that goes on and on has
 * Nim dozing beside an hourglass instead, and says it's still going.
 */
export function Waiting({ service, children }: { service: string; children: ComponentChildren }) {
  const stretch = useStretch();
  return (
    <div class="aa-waiting-scene tw:flex tw:flex-col tw:items-center tw:gap-3 tw:py-9 tw:px-4 tw:text-center">
      <WaitPicture service={service} stretch={stretch} />
      <p class={`${QUIET} tw:m-0`}>
        <span class={SHINE}>{children}</span>
      </p>
      {stretch === "long" ? (
        <p class={`${QUIET} aa-still-going tw:m-0`}>Still reading: some of AWS's answers take a while.</p>
      ) : null}
    </div>
  );
}

/** What a list says when a search finds nothing in it: Nim in the fog, over the words. */
export function Puzzled({ service, children }: { service: string; children: ComponentChildren }) {
  return (
    <div class="aa-puzzled-box tw:flex tw:flex-col tw:items-center tw:gap-2 tw:py-4 tw:text-center">
      {mascotShown.value ? <Scene service={service} mood="puzzled" /> : <MoodIcon mood="puzzled" />}
      <div>{children}</div>
    </div>
  );
}
