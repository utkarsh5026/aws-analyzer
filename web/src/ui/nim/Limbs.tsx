/**
 * Nim's arms and legs. Each is two bones that turn at two joints: a box for the shoulder or hip, and in it a box for
 * the elbow or knee, so a wave bends the elbow and a step lifts the knee. Where they rest is the mood's stance
 * (lib/nimLimbs.ts), as each joint's --aa-at; how they move from there is in styles/limbs.css, --aa-side making one
 * move serve both sides.
 */

import type { ComponentChildren } from "preact";
import { type Bend, FOREARM, type Grip, handAt, LENS_UP, UPPER_ARM } from "../../lib/nimLimbs";
import { Layer } from "./Layer";

const LINE = { "stroke-linecap": "round", "stroke-linejoin": "round", fill: "none" } as const;
const EDGE = "var(--nim-suit-edge)";
const GLOVE = "var(--nim-glove)";
const GRID = 120;

/** 1 for the limb on the left of the picture, which turns clockwise to go outwards, -1 for the right. */
type Side = 1 | -1;

const SHOULDER = { x: 40, y: 98 };
const HIP = { x: 49, y: 113 };
const THIGH = 9;
const SHIN = 8;
const SLEEVE_ENDS = 17;

const across = (x: number, side: Side) => (side > 0 ? x : GRID - x);

interface JointProps {
  name: string;
  x: number;
  y: number;
  angle: number;
  side: Side;
  children: ComponentChildren;
}

/** A box that turns about one point of the grid. */
function Joint({ name, x, y, angle, side, children }: JointProps) {
  const style = {
    "--aa-at": `${angle.toFixed(1)}deg`,
    "--aa-side": side,
    "transform-origin": `${(x / GRID) * 100}% ${(y / GRID) * 100}%`,
  };
  return (
    <span class={`aa-nim-joint aa-nim-${name}${side < 0 ? " aa-right" : ""}`} style={style}>
      {children}
    </span>
  );
}

interface LimbProps {
  names: [string, string];
  side: Side;
  from: { x: number; y: number };
  bones: [number, number];
  bend: Bend;
  colour: string;
  width: number;
  /** What's at the end of it: a hand or a shoe, and what it holds. */
  children: ComponentChildren;
}

/** Two bones: the first one's cloth is drawn again over the second, so the joint shows no seam. */
function Limb({ names, side, from, bones, bend, colour, width, children }: LimbProps) {
  const x = across(from.x, side);
  const middle = from.y + bones[0];
  const upper = `M${x} ${from.y} V${middle}`;
  const lower = `M${x} ${middle} v${bones[1]}`;
  return (
    <Joint name={names[0]} x={x} y={from.y} angle={bend.root} side={side}>
      <Layer name="bone">
        <path d={upper} stroke={EDGE} stroke-width={width + 5} {...LINE} />
      </Layer>
      <Joint name={names[1]} x={x} y={middle} angle={bend.joint} side={side}>
        <Layer name="bone">
          <path d={lower} stroke={EDGE} stroke-width={width + 5} {...LINE} />
          <path d={lower} stroke={colour} stroke-width={width} {...LINE} />
        </Layer>
        {children}
      </Joint>
      <Layer name="bone">
        <path d={upper} stroke={colour} stroke-width={width} {...LINE} />
      </Layer>
    </Joint>
  );
}

/** The fingers and thumb of a hand hanging down from (0, 0), its thumb towards the body. */
const FINGERS: Record<Grip, string> = {
  fist: "M0 0 L5 2",
  open: "M0 0 L-6.5 7 M0 0 L-1.5 10 M0 0 L4 8.5 M0 0 L8 1",
};

/** A white glove. */
function Hand({ x, y, side, grip }: { x: number; y: number; side: Side; grip: Grip }) {
  const palm = grip === "fist" ? 5.6 : 4.8;
  return (
    <g transform={`translate(${x} ${y}) scale(${side} 1)`}>
      <circle r={palm + 2.4} fill={EDGE} />
      <path d={FINGERS[grip]} stroke={EDGE} stroke-width="8.6" {...LINE} />
      <circle r={palm} fill={GLOVE} />
      <path d={FINGERS[grip]} stroke={GLOVE} stroke-width="4.4" {...LINE} />
    </g>
  );
}

const HAND_Y = SHOULDER.y + UPPER_ARM + FOREARM;
const ARM = {
  from: SHOULDER,
  bones: [UPPER_ARM, SLEEVE_ENDS] as [number, number],
  names: ["arm", "forearm"] as [string, string],
  colour: "var(--nim-suit)",
  width: 8.5,
};

/** What the free hand has: a spanner when there's work to do, a sign when there's a question or a
 * warning. */
export type Held = "spanner" | "question" | "warning" | "";

function QuestionBoard({ x, y }: { x: number; y: number }) {
  return (
    <>
      <rect
        x={x - 19}
        y={y - 60}
        width="38"
        height="36"
        rx="6"
        fill="var(--nim-glass)"
        stroke="var(--nim-edge)"
        stroke-width="3.4"
      />
      <path
        d={`M${x - 7} ${y - 47} q0 -7 7 -7 q7 0 7 6 q0 4.5 -7 7.5 v3 M${x} ${y - 31.5} v.2`}
        stroke="var(--nim-ink)"
        stroke-width="4.4"
        {...LINE}
      />
    </>
  );
}

function WarningBoard({ x, y }: { x: number; y: number }) {
  return (
    <>
      <path
        d={`M${x} ${y - 57} L${x + 19} ${y - 26} H${x - 19}Z`}
        fill="var(--nim-sun)"
        stroke="var(--nim-ink)"
        stroke-width="5"
        stroke-linejoin="round"
      />
      <path
        d={`M${x} ${y - 46} V${y - 38} M${x} ${y - 31.5} v.2`}
        stroke="var(--nim-ink)"
        stroke-width="4.4"
        {...LINE}
      />
    </>
  );
}

/** A sign, held upright whatever the arm's bend: it's drawn where the hand is and turned back. */
function Sign({ bend, held }: { bend: Bend; held: "question" | "warning" }) {
  const Board = held === "question" ? QuestionBoard : WarningBoard;
  const { out, down } = handAt(bend);
  const x = SHOULDER.x - out;
  const y = SHOULDER.y + down;
  const undone = `rotate(${-bend.joint} ${SHOULDER.x} ${SHOULDER.y + UPPER_ARM}) rotate(${-bend.root} ${SHOULDER.x} ${SHOULDER.y})`;
  return (
    <Layer name="sign">
      <g transform={undone}>
        <path d={`M${x} ${y + 9} V${y - 28}`} stroke="var(--nim-edge)" stroke-width="6" {...LINE} />
        <Board x={x} y={y} />
      </g>
    </Layer>
  );
}

/** The arm that isn't holding the glass, and what it has in hand. */
export function FreeArm({ bend, grip, held }: { bend: Bend; grip: Grip; held: Held }) {
  return (
    <Limb {...ARM} side={1} bend={bend}>
      {held === "question" || held === "warning" ? <Sign bend={bend} held={held} /> : null}
      <Layer name="hand">
        {held === "spanner" ? <Spanner x={SHOULDER.x} y={HAND_Y} /> : null}
        <Hand x={SHOULDER.x} y={HAND_Y} side={1} grip={grip} />
      </Layer>
    </Limb>
  );
}

function Spanner({ x, y }: { x: number; y: number }) {
  const shape = `M${x} ${y - 7} V${y + 17} M${x - 6} ${y + 25} Q${x - 6} ${y + 17} ${x} ${y + 17} Q${x + 6} ${y + 17} ${x + 6} ${y + 25}`;
  return (
    <>
      <path d={shape} stroke={EDGE} stroke-width="9" {...LINE} />
      <path d={shape} stroke="var(--nim-steel)" stroke-width="4.6" {...LINE} />
    </>
  );
}

/** Undoes the turns of an arm holding the glass up, so what's drawn upright at the eye is where the hand has it. */
function heldAtEye(): string {
  const x = across(SHOULDER.x, -1);
  const elbow = `rotate(${LENS_UP.joint} ${x} ${SHOULDER.y + UPPER_ARM})`;
  return `${elbow} rotate(${LENS_UP.root} ${x} ${SHOULDER.y})`;
}

/** The arm with the magnifying glass: `children` is the glass, drawn where it is over the eye. */
export function LensArm({ bend, children }: { bend: Bend; children: ComponentChildren }) {
  const x = across(SHOULDER.x, -1);
  return (
    <Limb {...ARM} side={-1} bend={bend}>
      <Layer name="lens">
        <g transform={heldAtEye()}>{children}</g>
      </Layer>
      <Layer name="hand">
        <Hand x={x} y={HAND_Y} side={-1} grip="fist" />
      </Layer>
    </Limb>
  );
}

/** One trouser leg and its shoe. */
export function Leg({ side, bend }: { side: Side; bend: Bend }) {
  const x = across(HIP.x, side);
  const sole = HIP.y + THIGH + SHIN;
  return (
    <Limb
      names={["leg", "shin"]}
      side={side}
      from={HIP}
      bones={[THIGH, SHIN - 3]}
      bend={bend}
      colour="var(--nim-trousers)"
      width={10}
    >
      <Layer name="shoe">
        <path
          d={`M${x + 7.5 * side} ${sole - 1} h${-14 * side} q${-7.5 * side} 1 ${-7.5 * side} 7.5 h${21.5 * side}z`}
          fill="var(--nim-shoe)"
          stroke={EDGE}
          stroke-width="2.4"
          stroke-linejoin="round"
        />
      </Layer>
    </Limb>
  );
}
