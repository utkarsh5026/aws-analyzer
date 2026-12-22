/**
 * Nim, the page's mascot: a small cloud that looks at things through a magnifying glass. It's the somebody in every
 * animation: it plays the lead in each service's scene (ui/scenes/), and on its own it says how things went with its
 * weather, so a mood reads before its face does: sun when something worked, a storm when it failed, fog when nothing
 * was found, a padlock when AWS said no, a pulled plug when the server is gone (lib/nim.ts picks the mood).
 *
 * Each layer is an <svg> box of its own on the same 120-unit grid, because a browser moves boxes on its compositor and
 * not the shapes in one. How they move is in styles/nim.css, by their names; a layer's own place is where it rests, so
 * a still Nim is a whole picture. It says nothing the words beside it don't, so screen readers skip it.
 */

import type { ComponentChildren } from "preact";
import type { Mood } from "../../lib/nim";

const INK = "var(--nim-ink)";
const EDGE = "var(--nim-edge)";
const GOLD = "var(--nim-gold)";
const GLASS = "var(--nim-glass)";
const RAIN = "var(--nim-rain)";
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
/** The moods whose weather goes on for as long as they're shown: something is still happening. */
const ONGOING: ReadonlySet<Mood> = new Set<Mood>(["working", "thinking", "waiting"]);

function Layer({ name, at = 0, children }: { name: string; at?: number; children: ComponentChildren }) {
  return (
    <svg class={`aa-nim-${name}`} style={{ "--aa-wait": `${at}s` }} viewBox="0 0 120 120" aria-hidden="true">
      {children}
    </svg>
  );
}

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

/** What's behind the cloud: the sun, or the moon and its stars. */
const SKIES: Partial<Record<Mood, ComponentChildren>> = {
  cheering: (
    <>
      <Layer name="rays">
        {RAYS.map((turn) => (
          <path
            key={turn}
            d="M88 -8 V0"
            transform={`rotate(${turn} 88 24)`}
            stroke={GOLD}
            stroke-width="5.5"
            {...LINE}
          />
        ))}
      </Layer>
      <Layer name="sun">
        <circle cx="88" cy="24" r="20" fill="var(--nim-sun)" />
      </Layer>
    </>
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
      {["M2 104 h24", "M38 111 h34", "M84 105 h14"].map((path, index) => (
        <Layer key={path} name="wind" at={index * 0.35}>
          <path d={path} stroke="var(--nim-shade)" stroke-width="4" {...LINE} />
        </Layer>
      ))}
    </>
  ),
  thinking: (
    <>
      {[
        [98, 34, 3.5],
        [106, 22, 5],
        [116, 6, 7.5],
      ].map(([x, y, r], index) => (
        <Layer key={x} name="thought" at={index * 0.28}>
          <circle cx={x} cy={y} r={r} fill="var(--nim-body)" stroke={EDGE} stroke-width="2" />
        </Layer>
      ))}
    </>
  ),
  waiting: (
    <>
      <Layer name="clock">
        <circle cx="100" cy="20" r="18" fill={GLASS} stroke={EDGE} stroke-width="3.5" />
        <path d="M100 6.5 v2.5 M100 31 v2.5 M86.5 20 h2.5 M111 20 h2.5" stroke={EDGE} stroke-width="2" {...LINE} />
      </Layer>
      <Layer name="hour">
        <path d="M100 20 V12.5" stroke={INK} stroke-width="3" {...LINE} />
      </Layer>
      <Layer name="minute">
        <path d="M100 20 V8.5" stroke={GOLD} stroke-width="2.5" {...LINE} />
      </Layer>
    </>
  ),
  asking: (
    <Layer name="bubble">
      <path
        d="M88 -6 h28 a7 7 0 0 1 7 7 v18 a7 7 0 0 1 -7 7 h-14 l-9 9 v-9 h-5 a7 7 0 0 1 -7 -7 v-18 a7 7 0 0 1 7 -7z"
        fill={GLASS}
        stroke={EDGE}
        stroke-width="3"
        stroke-linejoin="round"
      />
      <path
        d="M96.5 6 q0 -6 5.8 -6 q5.7 0 5.7 5 q0 3.5 -5.5 6 v2 M102.5 18.5 v.2"
        stroke={INK}
        stroke-width="3.4"
        {...LINE}
      />
    </Layer>
  ),
  napping: (
    <>
      {[
        [92, 34, 13],
        [100, 22, 16],
        [110, 8, 20],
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
  worried: <Drops xs={[34, 58, 84]} />,
  flopped: (
    <>
      <Drops xs={[22, 38, 80, 94]} heavy />
      <Layer name="bolt">
        <path
          d="M63 95 L50 112 H60 L55 126 L74 106 H64 L71 95Z"
          fill="var(--nim-sun)"
          stroke={EDGE}
          stroke-width="2"
          stroke-linejoin="round"
        />
      </Layer>
    </>
  ),
  puzzled: (
    <>
      {["M-4 87 H52 M20 107 H84", "M46 97 H122"].map((path, index) => (
        <Layer key={path} name={index ? "fog aa-back" : "fog"}>
          <path d={path} stroke={EDGE} stroke-width="9" {...LINE} />
          <path d={path} stroke={GLASS} stroke-width="6" {...LINE} />
        </Layer>
      ))}
      <Layer name="wonder">
        <Words text="?" x={102} y={24} size={30} />
      </Layer>
    </>
  ),
  empty: (
    <>
      <Layer name="ground">
        <path d="M-6 118 H126" stroke="var(--line-2)" stroke-width="3" {...LINE} />
      </Layer>
      <span class="aa-nim-blown">
        <Layer name="weed">
          <g stroke={EDGE} stroke-width="2.2" {...LINE}>
            <circle cx="60" cy="60" r="11" />
            <path d="M50 56 q10 -9 20 6 M52 67 q4 -14 16 -13 M56 50 q-3 13 9 20 M50 61 q11 5 20 -4" />
          </g>
        </Layer>
      </span>
    </>
  ),
  locked: (
    <Layer name="lock">
      <path d="M17 101 v-6 a9 9 0 0 1 18 0 v6" stroke={EDGE} stroke-width="4.5" {...LINE} />
      <rect x="10" y="100" width="32" height="24" rx="5" fill={GOLD} stroke={EDGE} stroke-width="3" />
      <path d="M26 110 v5" stroke={INK} stroke-width="4" {...LINE} />
    </Layer>
  ),
  offline: (
    <>
      <Layer name="socket">
        <path d="M-8 110 H8" stroke={EDGE} stroke-width="4" {...LINE} />
        <rect x="6" y="101" width="13" height="18" rx="3.5" fill={GLASS} stroke={EDGE} stroke-width="3" />
      </Layer>
      <Layer name="plug">
        <path d="M58 94 q0 16 -10 16 h-4" stroke={EDGE} stroke-width="4" {...LINE} />
        <path d="M31 106 h-6 M31 114 h-6" stroke={EDGE} stroke-width="3" {...LINE} />
        <rect x="31" y="102" width="13" height="16" rx="3.5" fill={GOLD} stroke={EDGE} stroke-width="3" />
      </Layer>
      <Layer name="spit">
        <path d="M22 97 l3 -6 M26 99 l6 -4 M20 96 l-2 -5" stroke={GOLD} stroke-width="2.5" {...LINE} />
      </Layer>
    </>
  ),
};

type Look = "open" | "shut" | "glad" | "squeezed" | "uneven" | "tired" | "sad" | "down" | "up";

const LOOKS: Partial<Record<Mood, Look>> = {
  napping: "shut",
  cheering: "glad",
  flopped: "squeezed",
  puzzled: "uneven",
  waiting: "tired",
  offline: "tired",
  worried: "sad",
  locked: "down",
  thinking: "up",
};

function Eye({ x, y = EYES_AT, r = 6.5 }: { x: number; y?: number; r?: number }) {
  return (
    <>
      <circle cx={x} cy={y} r={r} fill={INK} />
      <circle cx={x + r * 0.32} cy={y - r * 0.36} r={r * 0.34} fill="#fff" />
    </>
  );
}

/** Both eyes as one line drawing, the same for each. */
function EyeLines({ draw }: { draw: (x: number, side: 1 | -1) => string }) {
  return <path d={`${draw(LEFT_EYE, 1)} ${draw(RIGHT_EYE, -1)}`} stroke={INK} stroke-width="4" {...LINE} />;
}

function Eyes({ look }: { look: Look }) {
  if (look === "shut") return <EyeLines draw={(x) => `M${x - 6} 61 Q${x} 70 ${x + 6} 61`} />;
  if (look === "glad") return <EyeLines draw={(x) => `M${x - 6} 65 Q${x} 54 ${x + 6} 65`} />;
  if (look === "squeezed") {
    return <EyeLines draw={(x, side) => `M${x - 5 * side} 56.5 L${x + 4 * side} 62 L${x - 5 * side} 67.5`} />;
  }
  if (look === "uneven") {
    return (
      <>
        <Eye x={LEFT_EYE} r={5} />
        <Eye x={RIGHT_EYE} r={8.5} />
        <path d="M37 49 q7 -5 14 -1" stroke={INK} stroke-width="3.2" {...LINE} />
      </>
    );
  }
  if (look === "tired") {
    return (
      <>
        <Eye x={LEFT_EYE} y={65.5} r={4} />
        <Eye x={RIGHT_EYE} y={65.5} r={4} />
        <EyeLines draw={(x) => `M${x - 7} 64 Q${x} 56 ${x + 7} 64`} />
      </>
    );
  }
  const y = { down: EYES_AT + 3.5, up: EYES_AT - 4 }[look as string] ?? EYES_AT;
  return (
    <>
      <Eye x={LEFT_EYE} y={y} />
      <Eye x={RIGHT_EYE} y={y} />
      {look === "sad" ? <path d="M37 53 q6 -1 10 -5" stroke={INK} stroke-width="3.2" {...LINE} /> : null}
    </>
  );
}

const SMILE = "M56 77 Q60 82 64 77";
const FROWN = "M55 80 Q60 74 65 80";
const MOUTHS: Partial<Record<Mood, string>> = {
  flopped: FROWN,
  worried: FROWN,
  locked: FROWN,
  offline: "M55 79 q2.5 -3 5 0 t5 0",
  puzzled: "M56 80 l8 -2",
  empty: "M56 78.5 h8",
  waiting: "M56 78.5 h8",
};

function Mouth({ mood }: { mood: Mood }) {
  if (mood === "cheering") return <path d="M53 75 h14 q-1 11 -7 11 t-7 -11z" fill={INK} />;
  if (mood === "napping" || mood === "thinking") return <ellipse cx="60" cy="79" rx="2.8" ry="2.5" fill={INK} />;
  return <path d={MOUTHS[mood] ?? SMILE} stroke={INK} stroke-width="3.4" {...LINE} />;
}

function Cloud() {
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
      <ellipse cx="32" cy="76" rx="6" ry="3.5" fill="var(--nim-shine)" />
    </Layer>
  );
}

function Lens() {
  return (
    <Layer name="lens">
      <path d="M88 77 L103 95" stroke={EDGE} stroke-width="11" {...LINE} />
      <path d="M88 77 L103 95" stroke={GOLD} stroke-width="6" {...LINE} />
      <circle cx="77" cy="62" r="17" fill={GLASS} stroke={EDGE} stroke-width="8" />
      <circle cx="77" cy="62" r="17" fill="none" stroke={GOLD} stroke-width="4.5" />
    </Layer>
  );
}

interface NimProps {
  mood?: Mood;
  /** How wide and high its box is, in pixels; its weather spills over a little. */
  size?: number;
  /** Only the cloud and its face, filling the box: for a mark or a token, where weather would be specks. */
  isSmall?: boolean;
  /** Plays until it's taken away, rather than a few rounds. */
  isEndless?: boolean;
}

export function Nim({ mood = "", size = 96, isSmall = false, isEndless = false }: NimProps) {
  const looks = [
    "aa-nim",
    mood ? `aa-is-${mood}` : "aa-is-calm",
    isSmall ? "aa-small" : "",
    isEndless || ONGOING.has(mood) ? "aa-endless" : "",
  ];
  return (
    <span class={looks.filter(Boolean).join(" ")} style={{ "--nim": `${size}px` }} aria-hidden="true">
      {isSmall ? null : SKIES[mood]}
      <span class="aa-nim-self">
        <Cloud />
        <Lens />
        <Layer name="eyes">
          <Eyes look={LOOKS[mood] ?? "open"} />
        </Layer>
        <Layer name="mouth">
          <Mouth mood={mood} />
        </Layer>
      </span>
      {isSmall ? null : WEATHERS[mood]}
    </span>
  );
}
