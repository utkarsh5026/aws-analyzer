/**
 * A service's own small animation, about what the service does: files dropping into a bucket for S3, events waking
 * functions for Lambda, a token walking a workflow for Step Functions (drawings.tsx). It plays for as long as the
 * service is being read, a few rounds where it only greets (a service's page, Home), and again when it's pointed at;
 * a click makes it jump. It has moods too: it naps when nothing needs doing, cheers when something worked, flops when it
 * didn't and looks puzzled when nothing was found. Under reduced motion it's a still picture. It says nothing the words beside it don't, so screen readers skip it.
 */

import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { QUIET, SHINE } from "../look";
import { prefersStillness } from "../stillness";
import { DRAWINGS, type Drawing, type Piece } from "./drawings";

const POKE_SPARKS = [
  [-52, -26],
  [-26, -42],
  [0, -48],
  [26, -42],
  [52, -26],
  [58, 12],
  [-58, 12],
] as const;
const JUMP: Keyframe[] = [
  { scale: "1 1", translate: "0 0" },
  { scale: "1.08 .88", translate: "0 0", offset: 0.18 },
  { scale: ".95 1.08", translate: "0 -14px", offset: 0.45 },
  { scale: "1.06 .92", translate: "0 0", offset: 0.75 },
  { scale: "1 1", translate: "0 0" },
];
const JUMP_MS = 520;
const FLOP: Keyframe[] = [
  { translate: "0 0", rotate: "0deg" },
  { translate: "-5px 0", rotate: "-3deg", offset: 0.2 },
  { translate: "5px 0", rotate: "3deg", offset: 0.4 },
  { translate: "-3px 0", rotate: "-2deg", offset: 0.6 },
  { translate: "0 0", rotate: "0deg" },
];
const FLOP_MS = 480;
const CHEERS = 2;
const SAID: Partial<Record<Mood, string[]>> = { napping: ["z", "z", "z"], puzzled: ["?"], flopped: ["!"] };
const WORTH_A_SCENE_MS = 250;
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
      viewBox="0 0 148 84"
      width="148"
      height="84"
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

/** How a scene feels about what the page found: '' is its own business as usual. */
export type Mood = "" | "napping" | "cheering" | "flopped" | "puzzled";

/** What a mood writes over the scene's character: a few z's, a question mark. */
function MoodWords({ mood, drawing }: { mood: Mood; drawing: Drawing }) {
  const face = drawing.pieces.find((piece) => piece.name.includes("aa-face"));
  const [left, top] = drawing.says ?? [(face?.left ?? 66) + 12, (face?.top ?? 20) - 8];
  return SAID[mood]?.map((word, index) => (
    <em key={index} class="aa-sc-said" style={{ left: `${left}px`, top: `${top}px`, "--aa-wait": `${index * 0.8}s` }}>
      {word}
    </em>
  ));
}

interface SceneProps {
  /** The service's key in the catalog. */
  service: string;
  /** Whether it plays until it's taken away (something is being read), rather than a few rounds. */
  isWorking?: boolean;
  mood?: Mood;
}

/** The service's scene, or nothing for a service that has none. */
export function Scene({ service, isWorking = false, mood = "" }: SceneProps) {
  const box = useRef<HTMLDivElement>(null);
  const [pokes, setPokes] = useState(0);
  useEffect(() => {
    if (prefersStillness()) return;
    if (mood === "flopped") box.current?.animate(FLOP, { duration: FLOP_MS });
    if (mood !== "cheering") return;
    box.current?.animate(JUMP, { duration: JUMP_MS, easing: "ease-out", iterations: CHEERS });
    setPokes((now) => now + 1);
  }, [mood]);
  const drawing = DRAWINGS[service];
  if (!drawing) return null;
  const poke = (event: PointerEvent) => {
    if (prefersStillness() || !(event.currentTarget instanceof HTMLElement)) return;
    event.currentTarget.animate(JUMP, { duration: JUMP_MS, easing: "ease-out" });
    setPokes(pokes + 1);
  };
  return (
    <div
      ref={box}
      class={`aa-scene aa-scene-${service}${isWorking ? " aa-working" : ""}${mood ? ` aa-${mood}` : ""}`}
      aria-hidden="true"
      onPointerDown={poke}
    >
      <Layer>{drawing.behind}</Layer>
      {drawing.pieces.map((piece, index) => (
        <span key={index} class={pieceClass(piece.name)} style={pieceStyle(piece)}>
          {piece.text}
        </span>
      ))}
      {drawing.front ? <Layer isFront>{drawing.front}</Layer> : null}
      <MoodWords mood={mood} drawing={drawing} />
      {pokes ? <PokeSparks key={`poke-${pokes}`} /> : null}
    </div>
  );
}

/**
 * What a page shows while it reads a service: the service's scene at work, and what's being read in words. The scene
 * comes after a moment, its room kept, so a read that's done at once never builds one.
 */
export function Waiting({ service, children }: { service: string; children: ComponentChildren }) {
  const [isLong, setIsLong] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setIsLong(true), WORTH_A_SCENE_MS);
    return () => window.clearTimeout(timer);
  }, []);
  return (
    <div class="aa-waiting-scene tw:flex tw:flex-col tw:items-center tw:gap-3 tw:py-9 tw:px-4 tw:text-center">
      <div class="tw:h-[84px]">{isLong ? <Scene service={service} isWorking /> : null}</div>
      <p class={`${QUIET} tw:m-0`}>
        <span class={SHINE}>{children}</span>
      </p>
    </div>
  );
}

/** What a list says when a search finds nothing in it: the service's character puzzled over the words. */
export function Puzzled({ service, children }: { service: string; children: ComponentChildren }) {
  return (
    <div class="aa-puzzled-box tw:flex tw:flex-col tw:items-center tw:gap-2 tw:py-4 tw:text-center">
      <Scene service={service} mood="puzzled" />
      <div>{children}</div>
    </div>
  );
}
