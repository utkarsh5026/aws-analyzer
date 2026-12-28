/**
 * What Nim has with it: the things it holds up, and the ones lying about or stuck on it. Each held one is drawn upright
 * round the point its hand is at; how it moves is in styles/props.css.
 */

import type { JSX } from "preact";
import { Layer } from "./Layer";

const LINE = { "stroke-linecap": "round", "stroke-linejoin": "round", fill: "none" } as const;
const INK = "var(--nim-ink)";
const EDGE = "var(--nim-edge)";
const DARK = "var(--nim-suit-edge)";
const SUN = "var(--nim-sun)";
const PAPER = "var(--nim-glass)";

interface At {
  x: number;
  y: number;
}

/** The stick a board is on. */
function Stick({ x, y }: At) {
  return <path d={`M${x} ${y + 9} V${y - 28}`} stroke={EDGE} stroke-width="6" {...LINE} />;
}

function QuestionBoard({ x, y }: At) {
  return (
    <>
      <Stick x={x} y={y} />
      <rect x={x - 19} y={y - 60} width="38" height="36" rx="6" fill={PAPER} stroke={EDGE} stroke-width="3.4" />
      <path
        d={`M${x - 7} ${y - 47} q0 -7 7 -7 q7 0 7 6 q0 4.5 -7 7.5 v3 M${x} ${y - 31.5} v.2`}
        stroke={INK}
        stroke-width="4.4"
        {...LINE}
      />
    </>
  );
}

function WarningBoard({ x, y }: At) {
  return (
    <>
      <Stick x={x} y={y} />
      <path
        d={`M${x} ${y - 57} L${x + 19} ${y - 26} H${x - 19}Z`}
        fill={SUN}
        stroke={INK}
        stroke-width="5"
        stroke-linejoin="round"
      />
      <path d={`M${x} ${y - 46} V${y - 38} M${x} ${y - 31.5} v.2`} stroke={INK} stroke-width="4.4" {...LINE} />
    </>
  );
}

/** A coffee to go, held round its sleeve. */
function Cup({ x, y }: At) {
  return (
    <g stroke={DARK} stroke-width="2.6" stroke-linejoin="round">
      <path d={`M${x - 9} ${y - 13} h18 l-2.5 25 h-13z`} fill="#fff" />
      <path d={`M${x - 8.2} ${y - 5} h16.4 l-1.2 11 h-14z`} fill="var(--nim-desk)" />
      <path d={`M${x - 11} ${y - 13} l1.5 -6 h19 l1.5 6z`} fill="var(--nim-gold)" />
    </g>
  );
}

function Trophy({ x, y }: At) {
  return (
    <g stroke={EDGE} stroke-width="3" stroke-linejoin="round" stroke-linecap="round">
      <path
        d={`M${x - 11} ${y - 34} h-8 q0 13 11 14 M${x + 11} ${y - 34} h8 q0 13 -11 14`}
        fill="none"
        stroke-width="3.4"
      />
      <path d={`M${x} ${y - 14} v12`} stroke-width="6" />
      <path d={`M${x - 12} ${y - 39} h24 q1 26 -12 26 q-13 0 -12 -26z`} fill={SUN} />
      <path d={`M${x - 9} ${y - 3} h18 v7 h-18z`} fill="var(--nim-gold)" />
      <path
        d={`M${x} ${y - 34} l2 4.2 4.6 .6 -3.4 3.2 .9 4.6 -4.1 -2.3 -4.1 2.3 .9 -4.6 -3.4 -3.2 4.6 -.6z`}
        fill="#fff"
        stroke="none"
      />
    </g>
  );
}

/** A little red bug, its head up: what was wrong. */
export function RedBug({ x, y }: At) {
  return (
    <g stroke="var(--nim-bug-edge)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
      <path
        d={`M${x - 5} ${y - 2} l-4 -2 M${x - 5} ${y + 2} h-4.5 M${x + 5} ${y - 2} l4 -2 M${x + 5} ${y + 2} h4.5 M${x - 2} ${y - 7} l-2 -3 M${x + 2} ${y - 7} l2 -3`}
      />
      <circle cx={x} cy={y - 5} r="3.2" fill="var(--nim-bug-edge)" />
      <ellipse cx={x} cy={y + 1} rx="6" ry="5.6" fill="var(--nim-bug)" />
      <path d={`M${x} ${y - 4} v10`} stroke-width="1.6" />
    </g>
  );
}

/** A jar with the bug in it. */
function BugJar({ x, y }: At) {
  const glass = `M${x - 9} ${y - 25} h18 q4 2 4 6 v19 q0 5 -5 5 h-16 q-5 0 -5 -5 v-19 q0 -4 4 -6z`;
  return (
    <>
      <path d={glass} fill={PAPER} opacity=".85" />
      <g class="aa-nim-caught">
        <RedBug x={x} y={y - 11} />
      </g>
      <path d={glass} stroke={DARK} stroke-width="2.8" {...LINE} />
      <path d={`M${x - 8} ${y - 17} v8`} stroke="#fff" stroke-width="2.4" {...LINE} />
      <rect
        x={x - 11}
        y={y - 31}
        width="22"
        height="7"
        rx="2.5"
        fill="var(--nim-gold)"
        stroke={DARK}
        stroke-width="2.6"
      />
    </>
  );
}

/** A white flag. */
function Flag({ x, y }: At) {
  return (
    <>
      <path d={`M${x} ${y + 8} V${y - 42}`} stroke={EDGE} stroke-width="5" {...LINE} />
      <path
        class="aa-nim-cloth"
        d={`M${x} ${y - 42} q-9 -6 -17 0 t-17 0 v22 q8 6 17 0 t17 0z`}
        fill="#fff"
        stroke={EDGE}
        stroke-width="2.8"
        stroke-linejoin="round"
      />
    </>
  );
}

/** A folded map with a route to a cross. */
function PaperMap({ x, y }: At) {
  return (
    <g class="aa-nim-map">
      <path
        d={`M${x - 24} ${y - 25} l16 5 16 -5 16 5 v29 l-16 -5 -16 5 -16 -5z`}
        fill={PAPER}
        stroke={EDGE}
        stroke-width="3"
        stroke-linejoin="round"
      />
      <path d={`M${x - 8} ${y - 19} v28 M${x + 8} ${y - 24} v28`} stroke={EDGE} stroke-width="1.6" opacity=".5" />
      <path
        d={`M${x - 18} ${y - 2} q6 -11 13 -5 t11 -4`}
        stroke="var(--nim-rain)"
        stroke-width="2.8"
        stroke-dasharray="1 4.6"
        {...LINE}
      />
      <path
        d={`M${x + 13} ${y - 15} l6 6 M${x + 19} ${y - 15} l-6 6`}
        stroke="var(--nim-tie)"
        stroke-width="3.2"
        {...LINE}
      />
    </g>
  );
}

/** A big old key, its teeth downwards. */
function Key({ x, y }: At) {
  const shape = `M${x} ${y} v22 M${x} ${y + 14} h6 M${x} ${y + 21} h7`;
  return (
    <>
      <circle cx={x} cy={y - 9} r="7" stroke={EDGE} stroke-width="8" fill="none" />
      <path d={shape} stroke={EDGE} stroke-width="8" {...LINE} />
      <circle cx={x} cy={y - 9} r="7" stroke={SUN} stroke-width="3.4" fill="none" />
      <path d={shape} stroke={SUN} stroke-width="3.4" {...LINE} />
    </>
  );
}

/** A watering can, its spout to the left. */
function WateringCan({ x, y }: At) {
  const tin = { fill: "var(--nim-box)", stroke: "var(--nim-box-edge)", "stroke-width": 2.8 };
  return (
    <g stroke-linejoin="round" stroke-linecap="round">
      <path d={`M${x + 4} ${y - 4} q13 -8 12 6 q-1 9 -9 9`} {...tin} fill="none" stroke-width="4" />
      <path d={`M${x - 9} ${y + 9} l-13 -13 3 -4 14 9z`} {...tin} />
      <path d={`M${x - 26} ${y - 2} l8 -9`} {...tin} stroke-width="4.5" />
      <path d={`M${x - 9} ${y - 5} h18 l2 19 h-22z`} {...tin} />
      <path d={`M${x - 8} ${y + 1} h16`} stroke="var(--nim-box-lid)" stroke-width="2.6" />
    </g>
  );
}

const THINGS = {
  can: WateringCan,
  question: QuestionBoard,
  warning: WarningBoard,
  cup: Cup,
  trophy: Trophy,
  flag: Flag,
  jar: BugJar,
  map: PaperMap,
  key: Key,
} satisfies Record<string, (at: At) => JSX.Element>;

/** What the free hand holds. */
export type Held = keyof typeof THINGS;

export function HeldThing({ thing, x, y }: At & { thing: Held }) {
  const Thing = THINGS[thing];
  return <Thing x={x} y={y} />;
}

const BULB = "M111 9 q-9 -6 -9 -15 a13 13 0 0 1 26 0 q0 9 -9 15z";

/** An idea: a bulb that flickers, then stays lit. */
export function Bulb() {
  return (
    <>
      <Layer name="bulb">
        <path d={BULB} fill={PAPER} stroke={EDGE} stroke-width="3" stroke-linejoin="round" />
      </Layer>
      <Layer name="light">
        <path d={BULB} fill={SUN} stroke={EDGE} stroke-width="3" stroke-linejoin="round" />
        <path
          d="M95 -18 l-6 -4 M115 -26 v-7 M135 -18 l6 -4 M93 -3 h-6 M137 -3 h6"
          stroke={SUN}
          stroke-width="4"
          {...LINE}
        />
      </Layer>
      <Layer name="bulb">
        <path d="M111 -5 l4 4 4 -4 M115 -1 V8" stroke={EDGE} stroke-width="2.2" {...LINE} />
        <path d="M110 12 h10 M112 17 h6" stroke="var(--nim-steel)" stroke-width="4" {...LINE} />
      </Layer>
    </>
  );
}

/** Far enough to the side for an arm to swing past. */
const BESIDE = "translate(-8 0)";
const PETALS = [0, 72, 144, 216, 288];

/** The flower a calm Nim looks after, and the water it gets. */
export function PottedFlower() {
  const leaf = { fill: "var(--nim-leaf)", stroke: "var(--nim-leaf-edge)", "stroke-width": 2.2 };
  return (
    <>
      <Layer name="flower">
        <g transform={BESIDE}>
          <path d="M-2 127 V108" stroke="var(--nim-leaf-edge)" stroke-width="3.4" {...LINE} />
          <path
            d="M-2 121 q-10 1 -11 -8 q10 -1 11 8z M-2 118 q9 0 10 -8 q-10 0 -10 8z"
            stroke-linejoin="round"
            {...leaf}
          />
          {PETALS.map((turn) => (
            <circle
              key={turn}
              cx="-2"
              cy="96.5"
              r="4.8"
              transform={`rotate(${turn} -2 103)`}
              fill="var(--nim-heart)"
              stroke={EDGE}
              stroke-width="2"
            />
          ))}
          <circle cx="-2" cy="103" r="4.4" fill={SUN} stroke={EDGE} stroke-width="1.8" />
        </g>
      </Layer>
      <Layer name="pot">
        <g transform={BESIDE}>
          <path
            d="M-11 127 h18 l-2.5 13 h-13z"
            fill="#d9774a"
            stroke={EDGE}
            stroke-width="2.6"
            stroke-linejoin="round"
          />
          <path d="M-13 125.5 h22 v4.5 h-22z" fill="#e88d5f" stroke={EDGE} stroke-width="2.6" stroke-linejoin="round" />
        </g>
      </Layer>
      <Layer name="pour">
        <g transform={BESIDE}>
          <path d="M-15 95 v5 M-9 99 v5 M-3 94 v5" stroke="var(--nim-rain)" stroke-width="3.8" {...LINE} />
        </g>
      </Layer>
    </>
  );
}

/** The teddy it sleeps with. */
export function Teddy() {
  const fur = { fill: "var(--nim-desk)", stroke: "var(--nim-desk-edge)", "stroke-width": 2.6 };
  return (
    <Layer name="teddy">
      <circle cx="14" cy="105" r="5" {...fur} />
      <circle cx="33" cy="105" r="5" {...fur} />
      <ellipse cx="23.5" cy="130" rx="11" ry="10" {...fur} />
      <circle cx="12" cy="136" r="5" {...fur} />
      <circle cx="35" cy="136" r="5" {...fur} />
      <circle cx="23.5" cy="113" r="12" {...fur} />
      <ellipse cx="23.5" cy="117" rx="5.5" ry="4.5" fill={PAPER} />
      <path d="M18.5 111 q-2 2 -4 0 M32.5 111 q-2 2 -4 0 M23.5 116 v2.5" stroke={INK} stroke-width="2" {...LINE} />
      <path d="M23.5 125 l-6 -3 v6z M23.5 125 l6 -3 v6z" fill="var(--nim-tie)" />
    </Layer>
  );
}

/** A plaster on its cheek. */
export function Plaster() {
  return (
    <Layer name="plaster">
      <g transform="rotate(-24 98 74)">
        <rect x="87" y="69.5" width="22" height="9" rx="4.5" fill="#ffe3bd" stroke={EDGE} stroke-width="2.2" />
        <path d="M95 72.5 v3 M98 72.5 v3 M101 72.5 v3" stroke={EDGE} stroke-width="1.6" {...LINE} />
      </g>
    </Layer>
  );
}

/** Stars going round its hat. */
export function DizzyStars() {
  return (
    <>
      {[0, 1, 2].map((index) => (
        <Layer key={index} name="dizzy" at={index * -0.8}>
          <path
            d="M60 0 l2.5 5.5 6 .7 -4.5 4 1.3 6 -5.3 -3 -5.3 3 1.3 -6 -4.5 -4 6 -.7z"
            fill={SUN}
            stroke={EDGE}
            stroke-width="2"
            stroke-linejoin="round"
          />
        </Layer>
      ))}
    </>
  );
}
