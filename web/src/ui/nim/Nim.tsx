/**
 * Nim, the page's mascot: a small cloud that looks at things through a magnifying glass. It's the somebody in every
 * animation: it plays the lead in each service's scene (ui/scenes/), and on its own it says how things went with its
 * weather, so a mood reads before its face does: sun when something worked, a storm when it failed, a map when nothing
 * was found, a padlock when AWS said no, a pulled plug when the server is gone (lib/nim.ts picks the mood).
 *
 * It wears a navy AWS cap, but for the hard hat it mends the plug in, and works in when it's small, and the nightcap
 * it sleeps in.
 *
 * It has arms and legs that bend at the elbow and knee (Limbs.tsx), so a mood is acted with all of it: it jumps with
 * its hands up, sits down and kicks, turns its map round (Props.tsx is what it holds). Small, it's a portrait of its
 * head and shoulders.
 *
 * Each layer is an <svg> box of its own on the same 120-unit grid, because a browser moves boxes on its compositor and
 * not the shapes in one. How they move is in styles/nim.css, by their names; a layer's own place is where it rests, so
 * a still Nim is a whole picture. It says nothing the words beside it don't, so screen readers skip it.
 *
 * Someone who has turned the mascot off (the Appearance menu) gets a plain icon in its place (MoodIcon.tsx).
 */

import type { ComponentChildren } from "preact";
import type { Mood } from "../../lib/nim";
import { stanceOf } from "../../lib/nimLimbs";
import { mascotShown } from "../../state";
import { Layer } from "./Layer";
import { FreeArm, Leg, LensArm, TypingArm } from "./Limbs";
import { MoodIcon } from "./MoodIcon";
import { Bulb, DizzyStars, type Held, Plaster, PottedFlower, RedBug, Teddy } from "./Props";

const INK = "var(--nim-ink)";
const EDGE = "var(--nim-edge)";
const GOLD = "var(--nim-gold)";
const GLASS = "var(--nim-glass)";
const RAIN = "var(--nim-rain)";
const TEAR = "var(--nim-tear)";
const CHEEK = "var(--nim-cheek)";
const RIM = "var(--nim-rim)";
const SUIT = "var(--nim-suit)";
const SUIT_EDGE = "var(--nim-suit-edge)";
const LINE = { "stroke-linecap": "round", "stroke-linejoin": "round", fill: "none" } as const;

const LEFT_EYE = 45;
const RIGHT_EYE = 77;
const EYES_AT = 62;
const RAYS = [0, 45, 90, 135, 180, 225, 270, 315];
const CONFETTI = [
  [-48, -34, "var(--nim-gold)"],
  [-30, -54, "var(--ok)"],
  [-6, -62, "var(--accent)"],
  [22, -58, "var(--nim-rain)"],
  [46, -38, "var(--ok)"],
  [56, -8, "var(--nim-gold)"],
  [-58, -4, "var(--nim-rain)"],
] as const;
/** The moods in which Nim has its mind on something, and no blush. */
const SERIOUS: ReadonlySet<Mood> = new Set<Mood>(["thinking"]);
/** The moods whose weather goes on for as long as they're shown: something is still happening. */
const ONGOING: ReadonlySet<Mood> = new Set<Mood>(["working", "thinking", "waiting"]);

function Drops({ xs, heavy = false }: { xs: number[]; heavy?: boolean }) {
  return xs.map((x, index) => (
    <Layer key={x} name={heavy ? "drop aa-heavy" : "drop"} at={((index * 2) % xs.length) * (heavy ? 0.17 : 0.4)}>
      <path d={`M${x} 101 q-5.5 9 0 11 q5.5 -2 0 -11z`} fill={RAIN} />
    </Layer>
  ));
}

function Words({ text, x, y, size }: { text: string; x: number; y: number; size: number }) {
  return (
    <text x={x} y={y} fill="var(--ink)" font-size={size} font-weight="700" font-family="var(--sans)">
      {text}
    </text>
  );
}

/** Bits of code that come off the laptop: brackets, a tag, a finished line. */
const CODE_BITS = [
  { text: "{ }", x: -18, y: 74, size: 20 },
  { text: "</>", x: 122, y: 70, size: 18 },
  { text: ";", x: 8, y: 34, size: 24 },
];

/** What's behind the cloud: the sun, the moon and its stars, or the padlock its key goes in. */
const SKIES: Partial<Record<Mood, ComponentChildren>> = {
  cheering: (
    <>
      <Layer name="rays">
        {RAYS.map((turn) => (
          <path
            key={turn}
            d="M97 -10 V-2"
            transform={`rotate(${turn} 97 22)`}
            stroke={GOLD}
            stroke-width="5.5"
            {...LINE}
          />
        ))}
      </Layer>
      <Layer name="sun">
        <circle cx="97" cy="22" r="20" fill="var(--nim-sun)" />
      </Layer>
    </>
  ),
  locked: (
    <Layer name="lock">
      <path d="M1 111 v-6 a9 9 0 0 1 18 0 v6" stroke={EDGE} stroke-width="4.5" {...LINE} />
      <rect x="-6" y="110" width="32" height="25" rx="5" fill={GOLD} stroke={EDGE} stroke-width="3" />
      <path d="M10 121 v5" stroke={INK} stroke-width="5" {...LINE} />
    </Layer>
  ),
  napping: (
    <>
      <Layer name="moon">
        <path d="M30 0 A19 19 0 1 0 43 31 A16 16 0 0 1 30 0Z" fill="var(--nim-sun)" />
      </Layer>
      <Layer name="star">
        <path d="M58 6 l2.2 5 5 2.2 -5 2.2 -2.2 5 -2.2 -5 -5 -2.2 5 -2.200z" fill="var(--nim-sun)" />
      </Layer>
      <Layer name="star" at={0.8}>
        <path d="M6 44 l1.6 3.6 3.6 1.6 -3.6 1.6 -1.6 3.6 -1.6 -3.6 -3.6 -1.6 3.6 -1.600z" fill="var(--nim-sun)" />
      </Layer>
    </>
  ),
};

/** What's before the cloud: its weather, and what it has in hand. */
const WEATHERS: Partial<Record<Mood, ComponentChildren>> = {
  working: (
    <>
      {CODE_BITS.map(({ text, x, y, size }, index) => (
        <Layer key={text} name="code" at={index * 0.6}>
          <Words text={text} x={x} y={y} size={size} />
        </Layer>
      ))}
    </>
  ),
  thinking: (
    <>
      {[
        [105, 33, 3.5],
        [113, 21, 5],
      ].map(([x, y, r], index) => (
        <Layer key={x} name="thought" at={index * 0.28}>
          <circle cx={x} cy={y} r={r} fill="var(--nim-body)" stroke={EDGE} stroke-width="2" />
        </Layer>
      ))}
      <Bulb />
    </>
  ),
  waiting: (
    <>
      {[4, 16, 28].map((x, index) => (
        <Layer key={x} name="dot" at={index * 0.25}>
          <circle cx={x} cy="22" r="4.2" fill={EDGE} />
        </Layer>
      ))}
      <span class="aa-nim-hourglass">
        <Layer name="glass">
          <path d="M102 -8 h24 q0 13 -10 20 q10 7 10 20 h-24 q0 -13 10 -20 q-10 -7 -10 -20z" fill={GLASS} />
        </Layer>
        <Layer name="sand">
          <path d="M104.5 0 h19 q-2 6 -9.5 11 q-7.5 -5 -9.5 -11z" fill="var(--nim-sun)" />
        </Layer>
        <Layer name="sand aa-below">
          <path d="M104 31 q2 -8 10 -11 q8 3 10 11z" fill="var(--nim-sun)" />
        </Layer>
        <Layer name="glass">
          <path
            d="M102 -8 h24 q0 13 -10 20 q10 7 10 20 h-24 q0 -13 10 -20 q-10 -7 -10 -20z"
            stroke={EDGE}
            stroke-width="3"
            {...LINE}
          />
          <path d="M98 -8 h32 M98 32 h32" stroke={EDGE} stroke-width="6" {...LINE} />
        </Layer>
      </span>
    </>
  ),
  napping: (
    <>
      <Teddy />
      {[
        [106, 20, 14],
        [112, 6, 18],
        [120, -10, 23],
      ].map(([x = 0, y = 0, size = 0], index) => (
        <Layer key={x} name="doze" at={index * 0.8}>
          <Words text="z" x={x} y={y} size={size} />
        </Layer>
      ))}
    </>
  ),
  cheering: (
    <>
      {CONFETTI.map(([x, y, colour]) => (
        <i key={`${x}.${y}`} class="aa-nim-confetti" style={{ "--aa-x": x, "--aa-y": y, background: colour }} />
      ))}
    </>
  ),
  relieved: (
    <>
      <Layer name="culprit">
        <RedBug x={12} y={133} />
      </Layer>
      <Layer name="eureka">
        <path d="M115 -4 V18 M115 29 v.2" stroke="var(--nim-bug)" stroke-width="7.5" {...LINE} />
      </Layer>
      <Layer name="phew">
        <path
          d="M74 93 q-7 0 -6 -6 q1 -5 6 -4 q3 -7 9 -4 q6 -1 6 5 q5 1 4 5 q-1 4 -6 4z"
          fill={GLASS}
          stroke={EDGE}
          stroke-width="2"
        />
      </Layer>
    </>
  ),
  flopped: (
    <>
      <Drops xs={[2, 14, 26, 94]} heavy />
      <Layer name="bolt">
        <path
          d="M115 97 L102 114 H112 L107 128 L126 108 H116 L123 97Z"
          fill="var(--nim-sun)"
          stroke={EDGE}
          stroke-width="2"
          stroke-linejoin="round"
        />
      </Layer>
    </>
  ),
  puzzled: (
    <Layer name="wonder">
      <Words text="?" x={102} y={24} size={30} />
    </Layer>
  ),
  empty: (
    <>
      <Layer name="box">
        <path d="M22 113 L10 105 L4 115 L18 122 M91 113 L103 105 L109 115 L95 122" fill="var(--nim-box-lid)" />
        <path
          d="M22 113 L10 105 L4 115 L18 122 M91 113 L103 105 L109 115 L95 122"
          stroke="var(--nim-box-edge)"
          stroke-width="3"
          {...LINE}
        />
        <path
          d="M20 113 H92 L89 141 H23Z"
          fill="var(--nim-box)"
          stroke="var(--nim-box-edge)"
          stroke-width="3"
          stroke-linejoin="round"
        />
        <path d="M50 113 h12 v10 h-12z" fill="var(--nim-box-lid)" />
      </Layer>
      <span class="aa-nim-moth">
        <Layer name="wings">
          <path
            d="M12 26 C2 10 -8 16 -4 26 C-6 34 4 38 12 28 C20 38 30 34 28 26 C32 16 22 10 12 26Z"
            fill="var(--nim-moth)"
            stroke="var(--nim-box-edge)"
            stroke-width="2.4"
            stroke-linejoin="round"
          />
        </Layer>
        <Layer name="bug">
          <path d="M12 22 V33 M11 20 L7 14 M13 20 L17 14" stroke="var(--nim-box-edge)" stroke-width="3" {...LINE} />
        </Layer>
      </span>
    </>
  ),
  offline: (
    <>
      <Layer name="socket">
        <path d="M-24 110 H-10" stroke={EDGE} stroke-width="4" {...LINE} />
        <rect x="-12" y="101" width="13" height="18" rx="3.5" fill={GLASS} stroke={EDGE} stroke-width="3" />
      </Layer>
      <Layer name="plug">
        <path d="M26 110 q8 2 5 13 q-3 12 -16 12 h-12" stroke={EDGE} stroke-width="4" {...LINE} />
        <path d="M13 106 h-6 M13 114 h-6" stroke={EDGE} stroke-width="3" {...LINE} />
        <rect x="13" y="102" width="13" height="16" rx="3.5" fill={GOLD} stroke={EDGE} stroke-width="3" />
      </Layer>
      <Layer name="spit">
        <path d="M4 97 l3 -6 M8 99 l6 -4 M2 96 l-2 -5" stroke={GOLD} stroke-width="2.5" {...LINE} />
      </Layer>
    </>
  ),
};

/** The weather on its face, which goes where the face goes. */
const FACE_WEATHERS: Partial<Record<Mood, ComponentChildren>> = {
  working: (
    <>
      <Layer name="bead">
        <path d="M31 47 q-6 10 0 12 q6 -2 0 -12z" fill={TEAR} stroke={EDGE} stroke-width="2" />
      </Layer>
      <Layer name="bead" at={0.7}>
        <path d="M99 45 q-6 10 0 12 q6 -2 0 -12z" fill={TEAR} stroke={EDGE} stroke-width="2" />
      </Layer>
      {["M104 34 q9 -3 11 3 q-3 5 -11 -3z", "M106 22 q8 -7 12 -2 q0 6 -12 2z", "M102 12 q4 -9 9 -6 q2 6 -9 6z"].map(
        (path, index) => (
          <Layer key={path} name="spray" at={index * 0.08}>
            <path d={path} fill={TEAR} stroke={EDGE} stroke-width="2" />
          </Layer>
        ),
      )}
    </>
  ),
  relieved: (
    <Layer name="toil">
      <path d="M31 47 q-6 10 0 12 q6 -2 0 -12z" fill={TEAR} stroke={EDGE} stroke-width="2" />
    </Layer>
  ),
  napping: (
    <Layer name="snot">
      <circle cx="66" cy="86" r="9" fill={TEAR} opacity=".8" stroke={EDGE} stroke-width="2" />
      <path d="M61 84 q1 -4 4 -4.5" stroke="#fff" stroke-width="2.4" {...LINE} />
    </Layer>
  ),
  flopped: (
    <>
      <Plaster />
      <DizzyStars />
      {["M27 66 q-13 7 -8 12 q7 3 8 -12z", "M99 66 q13 7 8 12 q-7 3 -8 -12z"].map((path, index) => (
        <Layer key={path} name={index ? "tear aa-right" : "tear"} at={index * 0.3}>
          <path d={path} fill={TEAR} stroke={EDGE} stroke-width="2" />
        </Layer>
      ))}
    </>
  ),
};

type Look =
  | "open"
  | "shut"
  | "glad"
  | "starry"
  | "squeezed"
  | "uneven"
  | "tired"
  | "concerned"
  | "cross"
  | "straining"
  | "expectant"
  | "up"
  | "surprised";

const HELD: Partial<Record<Mood, Held>> = {
  asking: "question",
  worried: "warning",
  waiting: "cup",
  cheering: "trophy",
  relieved: "jar",
  flopped: "flag",
  puzzled: "map",
  locked: "key",
};

const LOOKS: Partial<Record<Mood, Look>> = {
  napping: "shut",
  cheering: "starry",
  relieved: "glad",
  flopped: "squeezed",
  puzzled: "uneven",
  waiting: "tired",
  offline: "tired",
  worried: "concerned",
  locked: "cross",
  thinking: "up",
  asking: "expectant",
  working: "straining",
  empty: "surprised",
};

function Eye({ x, y = EYES_AT, r = 7.5 }: { x: number; y?: number; r?: number }) {
  return (
    <>
      <circle cx={x} cy={y} r={r} fill={INK} />
      <circle cx={x + r * 0.32} cy={y - r * 0.36} r={r * 0.36} fill="#fff" />
      <circle cx={x - r * 0.36} cy={y + r * 0.42} r={r * 0.18} fill="#fff" />
    </>
  );
}

function StarEye({ x }: { x: number }) {
  return (
    <path
      d={`M${x} 52 l3 6.5 7 .8 -5.2 4.8 1.4 7 -6.2 -3.5 -6.2 3.5 1.4 -7 -5.2 -4.8 7 -.8z`}
      fill={INK}
      stroke={INK}
      stroke-width="2"
      stroke-linejoin="round"
    />
  );
}

/** An eye with a heavy lid: patient, or worn out. */
function HalfShutEye({ x }: { x: number }) {
  return (
    <>
      <path d={`M${x - 7.4} 60.5 a8 8 0 1 0 14.8 0z`} fill={INK} />
      <circle cx={x + 2.8} cy="64" r="2.5" fill="#fff" />
      <path d={`M${x - 9.5} 61.5 Q${x} 56.5 ${x + 9.5} 61.5`} stroke={INK} stroke-width="3.6" {...LINE} />
    </>
  );
}

/** Both eyes as one line drawing, the same for each. */
function EyeLines({ draw }: { draw: (x: number, side: 1 | -1) => string }) {
  return <path d={`${draw(LEFT_EYE, 1)} ${draw(RIGHT_EYE, -1)}`} stroke={INK} stroke-width="4.5" {...LINE} />;
}

function Brows({ path }: { path: string }) {
  return <path d={path} stroke={INK} stroke-width="3.6" {...LINE} />;
}

function Eyes({ look }: { look: Look }) {
  if (look === "shut") return <EyeLines draw={(x) => `M${x - 7} 61 Q${x} 71 ${x + 7} 61`} />;
  if (look === "glad") return <EyeLines draw={(x) => `M${x - 7} 66 Q${x} 53 ${x + 7} 66`} />;
  if (look === "starry") return [LEFT_EYE, RIGHT_EYE].map((x) => <StarEye key={x} x={x} />);
  if (look === "squeezed") {
    return <EyeLines draw={(x, side) => `M${x - 6 * side} 55 L${x + 5 * side} 62 L${x - 6 * side} 69`} />;
  }
  if (look === "straining") {
    return (
      <>
        <Eye x={LEFT_EYE} y={EYES_AT + 3} r={8} />
        <Eye x={RIGHT_EYE} y={EYES_AT + 3} r={8} />
        <Brows path="M37 51 q7 -1.5 13 1.5 M71 50.5 q6 -3.5 13 -2.5" />
      </>
    );
  }
  if (look === "expectant") {
    return (
      <>
        <Eye x={LEFT_EYE} />
        <Eye x={RIGHT_EYE} r={8.5} />
        <Brows path="M36 48 q7 -5 15 -2 M69 38 Q77 32 86 37" />
      </>
    );
  }
  if (look === "concerned") {
    return (
      <>
        <Eye x={LEFT_EYE} r={8} />
        <Eye x={RIGHT_EYE} r={8} />
        <Brows path="M35 50 q8 -1 13 -5 M71 40 q6 4 13 5" />
      </>
    );
  }
  if (look === "uneven") {
    return (
      <>
        <Eye x={LEFT_EYE} r={5.5} />
        <Eye x={RIGHT_EYE} r={10} />
        <Brows path="M36 48 q8 -7 16 -2" />
      </>
    );
  }
  if (look === "surprised") {
    return (
      <>
        <Eye x={LEFT_EYE} r={8.5} />
        <Eye x={RIGHT_EYE} r={8.5} />
        <Brows path="M36 46 q8 -7 16 -2 M70 36 q8 -4 14 2" />
      </>
    );
  }
  if (look === "tired") {
    return (
      <>
        <HalfShutEye x={LEFT_EYE} />
        <HalfShutEye x={RIGHT_EYE} />
      </>
    );
  }
  const y = look === "up" ? EYES_AT - 4 : EYES_AT;
  return (
    <>
      <Eye x={LEFT_EYE} y={y} />
      <Eye x={RIGHT_EYE} y={y} />
      {look === "up" ? <Brows path="M35 47 L52 50 M69 42 Q77 36 86 41" /> : null}
      {look === "cross" ? <Brows path="M34 47 L50 53 M70 40 L86 34" /> : null}
    </>
  );
}

const SMILE = "M50 78 Q57 87 64 79";
const MOUTHS: Partial<Record<Mood, string>> = {
  worried: "M52 83 q5 -3.5 10 -.5",
  locked: "M49 86 Q56 77 63 85",
  offline: "M48 82 q3 -4 6 0 t6 0",
  puzzled: "M50 84 q4 -5 7 -1 t7 -3",
  waiting: "M51 82 q5 4 10 0",
  thinking: "M50 82 L63 79.5",
  working: "M52 82 q5 -1.5 9 0",
  asking: "M51 81 q6 4 11 0",
};

/** An open mouth and its tongue: laughing, or wailing. */
function OpenMouth({ shape, tongue }: { shape: string; tongue: string }) {
  return (
    <>
      <path d={shape} fill={INK} stroke={INK} stroke-width="2" stroke-linejoin="round" />
      <path d={tongue} fill={CHEEK} />
    </>
  );
}

const LAUGH = { shape: "M46 76 h21 q-1 15 -10.5 15 t-10.5 -15z", tongue: "M50 86 q6.5 -6 13 0 q-6.5 7 -13 0z" };
const WAIL = { shape: "M46 91 q0 -14 10.5 -14 t10.5 14 q-10.5 3 -21 0z", tongue: "M50 91 q6.5 -7 13 0 q-6.5 2 -13 0z" };

/** A small round mouth: oh! */
function RoundMouth() {
  return <ellipse cx="56" cy="82" rx="4" ry="5" fill={INK} />;
}

/** The faces Nim goes through before it's relieved (styles/relief.css shows each in its turn). */
function FacesBefore() {
  return (
    <>
      <Layer name="eyes-worn">
        <Eyes look="tired" />
      </Layer>
      <Layer name="eyes-wide">
        <Eyes look="surprised" />
      </Layer>
      <Layer name="mouth-worn">
        <path d={MOUTHS.offline} stroke={INK} stroke-width="3.8" {...LINE} />
      </Layer>
      <Layer name="mouth-oh">
        <RoundMouth />
      </Layer>
    </>
  );
}

function Mouth({ mood, isGlad }: { mood: Mood; isGlad: boolean }) {
  if (isGlad || mood === "cheering") return <OpenMouth {...LAUGH} />;
  if (mood === "flopped") return <OpenMouth {...WAIL} />;
  if (mood === "empty") return <RoundMouth />;
  if (mood === "napping") return <ellipse cx="57" cy="82" rx="3.2" ry="2.8" fill={INK} />;
  return <path d={MOUTHS[mood] ?? SMILE} stroke={INK} stroke-width="3.8" {...LINE} />;
}

/** Nim's jacket, over a shirt and tie. */
function Jacket() {
  return (
    <Layer name="jacket">
      <path
        d="M42 90 H78 Q88 92 87 103 L84 121 H36 L33 103 Q32 92 42 90Z"
        fill={SUIT}
        stroke={SUIT_EDGE}
        stroke-width="2.8"
        stroke-linejoin="round"
      />
      <path d="M49 90 H71 L60 113Z" fill="#fff" />
      <path d="M56.5 95 h7 l-1.5 4 2.5 9 -4.5 5 -4.5 -5 2.5 -9z" fill="var(--nim-tie)" />
      <path
        d="M49 91 L43 102 L49 103 L60 114 M71 91 L77 102 L71 103 L60 114 V121"
        stroke="var(--nim-lapel)"
        stroke-width="2.6"
        {...LINE}
      />
      <circle cx="56" cy="117.5" r="1.4" fill="var(--nim-sun)" />
    </Layer>
  );
}

/** The suit where Nim is drawn small: a portrait's shoulders, with a shirt and tie broad enough to read at 20 pixels. */
function Bust() {
  return (
    <Layer name="bust">
      <path
        d="M20 125 Q19 97 42 90 H78 Q101 97 100 125Z"
        fill={SUIT}
        stroke={SUIT_EDGE}
        stroke-width="4"
        stroke-linejoin="round"
      />
      <path d="M41 88 H79 L60 124Z" fill="#fff" />
      <path d="M54 92 h12 l-2 7 5 17 -9 9 -9 -9 5 -17z" fill="var(--nim-tie)" />
      <path d="M40 90 L58 124 M80 90 L62 124" stroke="var(--nim-lapel)" stroke-width="4.5" {...LINE} />
    </Layer>
  );
}

/** The nightcap Nim sleeps in. */
function Nightcap() {
  return (
    <Layer name="cap">
      <path
        d="M43 36 Q54 1 82 12 Q98 19 101 34 Q88 23 78 33 Z"
        fill="var(--nim-cap)"
        stroke={EDGE}
        stroke-width="3"
        stroke-linejoin="round"
      />
      <path d="M43 37 Q60 27 79 34" stroke={EDGE} stroke-width="11" {...LINE} />
      <path d="M43 37 Q60 27 79 34" stroke={GLASS} stroke-width="6.5" {...LINE} />
      <circle cx="101" cy="37" r="5.5" fill={GLASS} stroke={EDGE} stroke-width="2.5" />
    </Layer>
  );
}

/** The hard hat it mends things in, and a small Nim works in, where there's no room for its laptop. */
function HardHat() {
  return (
    <Layer name="hat">
      <path d="M37 41 Q36 5 64 5 Q91 5 93 37 Z" fill="var(--nim-hat)" stroke={EDGE} stroke-width="3" />
      <path d="M57 6 Q55 18 56 31 M72 6 Q75 17 75 30" stroke={EDGE} stroke-width="2.6" {...LINE} />
      <path d="M30 43 Q62 26 100 39" stroke={EDGE} stroke-width="10" {...LINE} />
      <path d="M30 43 Q62 26 100 39" stroke="var(--nim-hat)" stroke-width="5" {...LINE} />
    </Layer>
  );
}

/** What the cap says: "aws" over a smile, or a broad smile alone where Nim is too small for letters. */
function CapMark({ isSmall }: { isSmall: boolean }) {
  if (isSmall) {
    return <path d="M49 10 Q65 25 80 12 M70 7.5 L82 9 L79 20" stroke={GOLD} stroke-width="6" {...LINE} />;
  }
  return (
    <g transform="translate(0 -1.8)">
      <path
        d="M54.5 8 a4.4 4.6 0 1 0 0 6 M55 6 V16 M59.5 6 L62.1 15.5 L65 7.5 L67.9 15.5 L70.5 6 M81 7.5 Q78 5 75.8 7 Q74.2 9.4 78 10.7 Q82 12 80.2 14.7 Q77.8 16.6 74.4 14.5"
        stroke="#fff"
        stroke-width="2.9"
        {...LINE}
      />
      <path d="M50.5 20.5 Q65 28.5 79 21.5 M75 19.2 L80.6 19.8 L79 25" stroke={GOLD} stroke-width="2.8" {...LINE} />
    </g>
  );
}

/** The navy AWS cap Nim wears unless its mood has a hat of its own. */
function BaseballCap({ isSmall }: { isSmall: boolean }) {
  return (
    <Layer name="ballcap">
      <g transform="rotate(-4 64 30)">
        <path
          d="M35 35 C32 9 46 -4 65 -4 C85 -4 97 8 95 32 Q65 23 35 35Z"
          fill="var(--nim-ballcap)"
          stroke="var(--nim-ballcap-edge)"
          stroke-width="3"
          stroke-linejoin="round"
        />
        {isSmall ? null : (
          <path
            d="M43 6 Q39 16 40 29 M87 6 Q91 16 90 27"
            stroke="var(--nim-ballcap-seam)"
            stroke-width="1.8"
            {...LINE}
          />
        )}
        <ellipse cx="65" cy="-5" rx="5" ry="2.8" fill={GOLD} stroke="var(--nim-ballcap-edge)" stroke-width="2.4" />
        <CapMark isSmall={isSmall} />
        <path
          d="M33 35 Q65 20 97 32 Q106 40 98 43 Q66 32 33 45 Q23 43 33 35Z"
          fill={GOLD}
          stroke="var(--nim-ballcap-edge)"
          stroke-width="3"
          stroke-linejoin="round"
        />
      </g>
    </Layer>
  );
}

/** What's on Nim's head: a hat for its mood, else its cap. */
function Headwear({ mood, isSmall }: { mood: Mood; isSmall: boolean }) {
  if (mood === (isSmall ? "working" : "offline")) return <HardHat />;
  if (mood === "napping" && !isSmall) return <Nightcap />;
  return <BaseballCap isSmall={isSmall} />;
}

/** Two hearts that float up from a Nim that's petted. */
function Hearts() {
  return [
    [22, 26],
    [98, 14],
  ].map(([x, y], index) => (
    <Layer key={x} name="heart" at={index * 0.18}>
      <path d={`M${x} ${y} c-12 -8 -8 -18 0 -11 c8 -7 12 3 0 11z`} fill="var(--nim-heart)" />
    </Layer>
  ));
}

function Cloud({ hasBlush }: { hasBlush: boolean }) {
  return (
    <Layer name="body">
      <path
        d="M30 96 C4 96 2 64 26 61 C20 34 50 20 66 34 C84 21 105 40 96 60 C120 64 116 96 92 96Z"
        fill="var(--nim-body)"
        stroke={EDGE}
        stroke-width="3"
      />
      <path
        d="M109 71 C113 87 102 94 92 94.5 L30 94.5 C22 94.5 16 91 13 85 C50 92 94 90 109 71Z"
        fill="var(--nim-shade)"
      />
      <path d="M34 45 Q38 35 49 34" stroke="var(--nim-shine)" stroke-width="4.5" {...LINE} />
      {hasBlush ? (
        <>
          <ellipse cx="31" cy="76" rx="7" ry="4.5" fill={CHEEK} opacity=".75" />
          <ellipse cx="104" cy="74" rx="5" ry="4" fill={CHEEK} opacity=".75" />
        </>
      ) : null}
    </Layer>
  );
}

function Glass() {
  return (
    <>
      <path d="M88 77 L103 95" stroke={RIM} stroke-width="11" {...LINE} />
      <path d="M88 77 L103 95" stroke={GOLD} stroke-width="6" {...LINE} />
      <circle cx="77" cy="62" r="17" fill={GLASS} stroke={RIM} stroke-width="8" />
      <circle cx="77" cy="62" r="17" fill="none" stroke={GOLD} stroke-width="4.5" />
    </>
  );
}

function Face({ mood, isPetted }: { mood: Mood; isPetted: boolean }) {
  return (
    <>
      <span class="aa-nim-gaze">
        <Layer name="eyes">
          <Eyes look={isPetted ? "glad" : (LOOKS[mood] ?? "open")} />
        </Layer>
      </span>
      {mood === "relieved" && !isPetted ? <FacesBefore /> : null}
      <Layer name="mouth">
        <Mouth mood={mood} isGlad={isPetted} />
      </Layer>
    </>
  );
}

/** Where Nim works: a desk with its laptop on it, the lid towards us, and a coffee. */
function Desk() {
  const wood = { fill: "var(--nim-desk)", stroke: "var(--nim-desk-edge)", "stroke-width": 2.6 };
  return (
    <>
      <Layer name="desk">
        <path d="M3 122 h7 v17 h-7z M114 122 h7 v17 h-7z" stroke-linejoin="round" {...wood} />
        <rect x="-7" y="116" width="138" height="8" rx="3.5" {...wood} />
        <path d="M119 106 q7 -1 7 3.5 t-7 3.5" stroke={SUIT_EDGE} stroke-width="2.6" {...LINE} />
        <path
          d="M108 103 h11.5 v10 q0 2.5 -2.5 2.5 h-6.5 q-2.5 0 -2.5 -2.5z"
          fill={GOLD}
          stroke={SUIT_EDGE}
          stroke-width="2.6"
          stroke-linejoin="round"
        />
      </Layer>
      <Layer name="steam">
        <path d="M114 98 q-3 -3 0 -6 t0 -6" stroke="var(--nim-steel)" stroke-width="2.6" {...LINE} />
      </Layer>
      <Layer name="laptop">
        <rect x="39" y="91" width="42" height="25" rx="4" fill="var(--nim-lid)" stroke={SUIT_EDGE} stroke-width="2.8" />
        <path d="M52 103 q8 6 15.5 1 M63.5 101.5 l4.5 .5 -1.5 4.5" stroke={GOLD} stroke-width="2.8" {...LINE} />
      </Layer>
    </>
  );
}

/** A portrait: the cloud, its face and its shoulders. */
function Portrait({ mood, isPetted }: { mood: Mood; isPetted: boolean }) {
  return (
    <span class="aa-nim-self">
      <Bust />
      <Cloud hasBlush={isPetted || !SERIOUS.has(mood)} />
      <Layer name="lens">
        <Glass />
      </Layer>
      <Face mood={mood} isPetted={isPetted} />
      <Headwear mood={mood} isSmall />
    </span>
  );
}

/**
 * All of Nim, on its feet or sitting. The head is two boxes that move as one, because the arm with the glass goes
 * between them: before the cloud, behind the eyes that look through it.
 */
function Figure({ mood, isPetted, hasPlant }: { mood: Mood; isPetted: boolean; hasPlant: boolean }) {
  const { arm, grip, lensArm, legs } = stanceOf(mood, isPetted);
  const held = hasPlant ? "can" : HELD[mood];
  const isTyping = mood === "working" && !isPetted;
  return (
    <span class="aa-nim-stance">
      <Layer name="shadow">
        <ellipse cx="60" cy="138" rx="34" ry="4.5" fill="#000" />
      </Layer>
      <span class="aa-nim-self">
        <Leg side={1} bend={legs[0]} />
        <Leg side={-1} bend={legs[1]} />
        <span class="aa-nim-torso">
          <Jacket />
          <span class="aa-nim-head">
            <Cloud hasBlush={isPetted || !SERIOUS.has(mood)} />
          </span>
          {isTyping ? (
            <TypingArm side={-1} />
          ) : (
            <LensArm bend={lensArm}>
              <Glass />
            </LensArm>
          )}
          <span class="aa-nim-head">
            <Face mood={mood} isPetted={isPetted} />
            <Headwear mood={mood} isSmall={false} />
            {FACE_WEATHERS[mood]}
          </span>
          {isTyping ? <TypingArm side={1} /> : <FreeArm bend={arm} grip={grip} held={isPetted ? undefined : held} />}
        </span>
      </span>
      {isTyping ? <Desk /> : null}
      {hasPlant ? <PottedFlower /> : null}
    </span>
  );
}

interface NimProps {
  mood?: Mood;
  /** How wide and high its box is, in pixels; its weather spills over a little. */
  size?: number;
  /** Only the cloud and its face, filling the box: for a mark or a token, where weather would be specks. */
  isSmall?: boolean;
  /** Being petted: it laughs, whatever its weather. */
  isPetted?: boolean;
  /** Calm and staying a while, it has a flower to look after (idle.ts waters it). */
  isSettled?: boolean;
  /** Plays until it's taken away, rather than a few rounds. */
  isEndless?: boolean;
}

/** Nim itself, drawn whether or not the mascot is on: for its way home and back (home/HomeShow.tsx). */
export function Cloudy({
  mood = "",
  size = 96,
  isSmall = false,
  isPetted = false,
  isSettled = false,
  isEndless = false,
}: NimProps) {
  const looks = [
    "aa-nim",
    mood ? `aa-is-${mood}` : "aa-is-calm",
    isSmall ? "aa-small" : "",
    isSmall ? "" : "aa-dressed",
    isPetted ? "aa-petted" : "",
    isEndless || ONGOING.has(mood) ? "aa-endless" : "",
  ];
  return (
    <span class={looks.filter(Boolean).join(" ")} style={{ "--nim": `${size}px` }} aria-hidden="true">
      {isSmall ? null : SKIES[mood]}
      {isSmall ? (
        <Portrait mood={mood} isPetted={isPetted} />
      ) : (
        <Figure mood={mood} isPetted={isPetted} hasPlant={isSettled && !mood} />
      )}
      {isSmall ? null : WEATHERS[mood]}
      {isPetted ? <Hearts /> : null}
    </span>
  );
}

export function Nim(props: NimProps) {
  if (mascotShown.value) return <Cloudy {...props} />;
  const { mood = "", size = 96, isSmall = false } = props;
  return <MoodIcon mood={mood} isBare={isSmall} size={size} />;
}
