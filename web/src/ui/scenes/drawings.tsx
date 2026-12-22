/**
 * What each service's scene is made of: a still drawing (an SVG behind, and for S3 one in front) and the pieces that
 * move over it. A piece is an HTML box, not an SVG shape, because a browser moves boxes on its compositor, so a scene
 * stays smooth while the page is busy reading a report. How each piece moves is in styles/scenes.css, by its name; one
 * marked `aa-face` has a pair of eyes that blink, so every scene has somebody in it.
 */

import type { ComponentChildren } from "preact";

/** One moving piece: its name in scenes.css, where it rests, when it starts, and what's written on it. */
export interface Piece {
  name: string;
  left: number;
  top: number;
  delay?: number;
  width?: number;
  height?: number;
  turn?: number;
  /** Which way it goes, for pieces that share one movement: how far it travels. */
  goX?: number;
  goY?: number;
  text?: string;
}

export interface Drawing {
  /** Where its character's z's and question marks go, when the spot over its first face is taken. */
  says?: [number, number];
  behind: ComponentChildren;
  pieces: Piece[];
  front?: ComponentChildren;
}

const LAMBDA_ROWS = [3, 30, 57];
const QUEUE_ROWS = [9, 34, 59];
const GRID_COLUMNS = [0, 1, 2, 3, 4, 5, 6];
const GRID_ROWS = [0, 1, 2, 3];
const FOUND_CELLS = [
  [1, 2],
  [2, 0],
  [4, 3],
  [5, 1],
] as const;
const LOSS = [10, 24, 35, 42, 48, 51, 54, 55, 56];
const VECTORS = [
  [14, 18],
  [28, 62],
  [38, 30],
  [44, 70],
  [50, 10],
  [96, 12],
  [112, 66],
  [120, 24],
  [134, 48],
  [18, 42],
  [104, 74],
] as const;
const NEIGHBOURS = [
  [56, 30],
  [92, 36],
  [66, 62],
  [86, 58],
] as const;

const AGENT_CARDS = [13, 59, 105];
const QUESTION_X = 74;
const QUESTION_Y = 46;
const LEAN = 0.3;
const BURST = [
  [-13, -9],
  [0, -16],
  [13, -9],
  [15, 5],
  [-15, 5],
  [0, 13],
] as const;

/** A few dots thrown out from a point, `delay` seconds into the scene: a finish, or a bump. */
function burst(x: number, y: number, delay: number, look = ""): Piece[] {
  return BURST.map(([goX, goY]) => ({ name: `burst${look}`, left: x - 2, top: y - 2, delay, goX, goY }));
}

/** Files drop in and the bucket gulps each one down, then burps. */
const s3: Drawing = {
  behind: <ellipse cx="74" cy="42" rx="28" ry="7" />,
  pieces: [
    { name: "file", left: 55, top: 24, delay: 0, turn: -9 },
    { name: "file aa-two", left: 67, top: 20, delay: 0.7, turn: 3 },
    { name: "file aa-three", left: 79, top: 25, delay: 1.4, turn: 10 },
    { name: "eyes aa-face", left: 64, top: 54 },
    { name: "mouth", left: 70, top: 64 },
    { name: "burp", left: 98, top: 32, delay: 1.9 },
  ],
  front: <path d="M46 42 L53 75 Q74 83 95 75 L102 42 Q74 56 46 42 Z" />,
};

/** The functions sleep until an event reaches them; each wakes with a jump, runs and dozes off again. */
const lambda: Drawing = {
  behind: (
    <>
      {LAMBDA_ROWS.map((top) => (
        <path key={top} class="aa-faint" d={`M38 42 C68 42 70 ${top + 12} 98 ${top + 12}`} />
      ))}
      {LAMBDA_ROWS.map((top) => (
        <rect key={`box-${top}`} x="100" y={top} width="24" height="24" rx="6" />
      ))}
      {LAMBDA_ROWS.map((top) => (
        <path key={`lids-${top}`} class="aa-open" d={`M104.5 ${top + 12} q2.5 3 5 0 M114.5 ${top + 12} q2.5 3 5 0`} />
      ))}
      <circle cx="24" cy="42" r="13" />
      <path class="aa-solid" d="M26 33 L18 44 H23.5 L22 51 L30 40 H24.5 Z" />
    </>
  ),
  pieces: LAMBDA_ROWS.flatMap((top, index) => [
    { name: "event", left: 36, top: 38, delay: index * 0.6, goX: 62, goY: top + 12 - 42 },
    { name: `lit${index ? " aa-asleep" : ""}`, left: 100, top, delay: index * 0.6, text: "λ" },
    { name: `snore${index ? " aa-asleep" : ""}`, left: 127, top: top - 4, delay: index * 0.6, text: "z" },
  ]),
};

/** A token hops through the workflow, by one branch and then the other, and celebrates at the end. */
const stepfunctions: Drawing = {
  behind: (
    <>
      <path class="aa-faint" d="M28 42 H46 M68 42 L82 19 M68 42 L82 65 M104 19 L120 42 M104 65 L120 42" />
      <rect x="6" y="34" width="22" height="16" rx="8" />
      <rect x="46" y="34" width="22" height="16" rx="4" />
      <rect x="82" y="11" width="22" height="16" rx="4" />
      <rect x="82" y="57" width="22" height="16" rx="4" />
      <rect x="120" y="34" width="22" height="16" rx="8" />
    </>
  ),
  pieces: [
    { name: "state aa-often", left: 6, top: 34, delay: 0 },
    { name: "state aa-often", left: 46, top: 34, delay: 0.7 },
    { name: "state", left: 82, top: 11, delay: 1.4 },
    { name: "state", left: 82, top: 57, delay: 3.4 },
    { name: "state aa-often", left: 120, top: 34, delay: 2.1 },
    { name: "token aa-face aa-first", left: 10, top: 35, delay: 0, goY: -23 },
    { name: "token aa-face", left: 10, top: 35, delay: 2, goY: 23 },
    ...burst(131, 42, 2.16),
  ],
};

/** The gate lets requests through and answers back, and shakes its head at the one it turns away. */
const apigateway: Drawing = {
  behind: (
    <>
      <path class="aa-faint" d="M34 32 H114 M34 46 H114" />
      <rect x="8" y="24" width="24" height="32" rx="5" />
      <path class="aa-open" d="M8 32 H32" />
      <rect x="116" y="24" width="24" height="32" rx="5" />
      <path d="M122 34 H134 M122 40 H134 M122 46 H130" />
    </>
  ),
  pieces: [
    { name: "request", left: 34, top: 28, delay: 0, goX: 72 },
    { name: "answer", left: 34, top: 42, delay: 0, goX: 72 },
    { name: "request", left: 34, top: 28, delay: 1.2, goX: 72 },
    { name: "answer", left: 34, top: 42, delay: 1.2, goX: 72 },
    { name: "refused", left: 34, top: 60, delay: 0.6, goX: 24 },
    { name: "gate aa-face", left: 65, top: 14, delay: 0.6 },
    { name: "code", left: 42, top: 72, delay: 0.6, text: "403" },
  ],
};

/** One message published, a copy to every queue, each hopping up its line until its reader eats it. */
const messaging: Drawing = {
  behind: (
    <>
      <circle cx="22" cy="42" r="13" />
      <path d="M15.5 38 H28.5 V46.5 H15.5 Z M15.5 38 L22 43 L28.5 38" />
      {QUEUE_ROWS.map((top) => (
        <path key={`wire-${top}`} class="aa-faint" d={`M36 42 C58 42 58 ${top + 8} 78 ${top + 8}`} />
      ))}
      {QUEUE_ROWS.map((top) => (
        <path
          key={top}
          d={`M80 ${top} H140 V${top + 16} H80 Z M100 ${top} V${top + 16} M120 ${top} V${top + 16}`}
          stroke-linejoin="round"
        />
      ))}
    </>
  ),
  pieces: QUEUE_ROWS.flatMap((top, index) => [
    { name: "message", left: 34, top: 37, delay: index * 0.12, goX: 49, goY: top + 8 - 42 },
    { name: "message", left: 34, top: 37, delay: index * 0.12 + 1.3, goX: 49, goY: top + 8 - 42 },
    { name: "reader aa-face", left: 137, top: top + 1, delay: index * 0.12 + 2.1 },
  ]),
};

/** A key goes straight to its item, wherever it is in the table, and the item slides out to meet it. */
const dynamodb: Drawing = {
  behind: (
    <>
      <rect x="62" y="8" width="78" height="68" rx="6" />
      <path d="M62 21 H140 M62 35 H140 M62 49 H140 M62 63 H140 M86 8 V76" />
    </>
  ),
  pieces: [
    { name: "item", left: 63, top: 36, delay: 0.55 },
    { name: "item", left: 63, top: 64, delay: 1.85 },
    { name: "item", left: 63, top: 22, delay: 3.15 },
    { name: "key aa-face", left: 11, top: 37, delay: 0 },
  ],
};

/** Athena's owl flies the scan over every column, and what the query asked for pops up behind it. */
const athena: Drawing = {
  behind: (
    <>
      {GRID_COLUMNS.flatMap((column) =>
        GRID_ROWS.map((row) => (
          <rect
            key={`${column}-${row}`}
            class="aa-cell"
            x={12 + column * 18}
            y={13 + row * 15}
            width="15"
            height="11"
            rx="2.5"
          />
        )),
      )}
    </>
  ),
  pieces: [
    ...FOUND_CELLS.map(([column, row]) => ({
      name: "found",
      left: 12 + column * 18,
      top: 13 + row * 15,
      delay: 0.2 + column * 0.24,
    })),
    { name: "scan", left: 8, top: 6, delay: 0, goX: 120 },
    { name: "owl", left: 13, top: -9, delay: 0, goX: 120 },
  ],
};

/** The question lands among the vectors, calls out, and its nearest neighbours light up and lean in. */
const opensearch: Drawing = {
  behind: (
    <>
      {[...VECTORS, ...NEIGHBOURS].map(([x, y]) => (
        <circle key={`${x}-${y}`} class="aa-cell" cx={x} cy={y} r="3.5" />
      ))}
    </>
  ),
  pieces: [
    { name: "ripple", left: 46, top: 18, delay: 0 },
    { name: "ripple", left: 46, top: 18, delay: 0.5 },
    ...NEIGHBOURS.map(([x, y], index) => ({
      name: "near aa-face",
      left: x - 5,
      top: y - 5,
      delay: 0.55 + index * 0.13,
      goX: Math.round((QUESTION_X - x) * LEAN),
      goY: Math.round((QUESTION_Y - y) * LEAN),
    })),
    { name: "question aa-face", left: 67, top: 39, delay: 0 },
  ],
};

/** A document is cut into chunks, and one of them leaps into the answer that cites it. */
const bedrockKb: Drawing = {
  says: [80, -6],
  behind: (
    <>
      <path d="M8 18 H28 L38 28 V68 H8 Z M28 18 V28 H38" stroke-linejoin="round" />
      <path class="aa-faint" d="M14 36 H32 M14 44 H32 M14 52 H28 M14 60 H30" />
      <rect x="106" y="26" width="36" height="34" rx="8" />
      <path class="aa-faint" d="M113 36 H135 M113 43 H131" />
    </>
  ),
  pieces: [
    { name: "chunk", left: 58, top: 14, delay: 0, goX: -42, goY: 20 },
    { name: "chunk", left: 58, top: 36, delay: 0.15, goX: -42, goY: 4 },
    { name: "chunk", left: 58, top: 58, delay: 0.3, goX: -42, goY: -12 },
    { name: "passage aa-face", left: 58, top: 36, delay: 0, goX: 54, goY: 11 },
    { name: "cite", left: 112, top: 46, delay: 0, text: "[1]" },
  ],
};

/** A question, the robot scratching its head, and the answer written out. */
const bedrockChat: Drawing = {
  behind: (
    <>
      <path d="M96 32 H20 Q12 32 12 40 V66 Q12 74 20 74 H94 L104 80 V40 Q104 32 96 32 Z" stroke-linejoin="round" />
    </>
  ),
  pieces: [
    { name: "asked", left: 78, top: 5, delay: 0 },
    { name: "dot", left: 24, top: 49, delay: 0 },
    { name: "dot", left: 34, top: 49, delay: 0.12 },
    { name: "dot", left: 44, top: 49, delay: 0.24 },
    { name: "line", left: 24, top: 42, delay: 0, width: 66 },
    { name: "line", left: 24, top: 51, delay: 0.18, width: 58 },
    { name: "line", left: 24, top: 60, delay: 0.36, width: 38 },
    { name: "robot aa-face", left: 114, top: 52, delay: 0 },
  ],
};

/** A model training: it rolls down its own loss curve, epoch by epoch, and cheers when the job's bar is full. */
const sagemaker: Drawing = {
  behind: (
    <>
      <path class="aa-open" d="M14 6 V66 H138" stroke-linecap="round" stroke-linejoin="round" />
      <path class="aa-faint" d="M14 26 H138 M14 46 H138" />
    </>
  ),
  pieces: [
    ...LOSS.map((top, index) => ({ name: "epoch", left: 22 + index * 13, top, delay: index * 0.22 })),
    { name: "training", left: 14, top: 74, delay: 0 },
    { name: "learner aa-face", left: 19, top: 5, delay: 0 },
    ...burst(129, 54, 1.8),
  ],
};

/** Packets squeeze through the NAT gateway and out to the internet; one from outside bumps into the wall. */
const vpc: Drawing = {
  behind: (
    <>
      <rect x="6" y="6" width="100" height="72" rx="9" class="aa-dashed" />
      <rect x="13" y="13" width="36" height="58" rx="5" />
      <rect x="56" y="13" width="43" height="58" rx="5" />
      <rect class="aa-cell" x="21" y="21" width="20" height="13" rx="3" />
      <rect class="aa-cell" x="21" y="50" width="20" height="13" rx="3" />
      <circle cx="78" cy="42" r="8" />
      <circle cx="131" cy="42" r="11" />
      <path class="aa-faint" d="M120 42 H142 M131 31 Q122 42 131 53 Q140 42 131 31" />
    </>
  ),
  pieces: [
    { name: "packet aa-face", left: 25, top: 21, delay: 0, goY: 15 },
    { name: "packet aa-face", left: 25, top: 50, delay: 1.3, goY: -14 },
    { name: "stopped aa-face", left: 123, top: 62, delay: 0.6 },
    ...burst(107, 67, 1.33, " aa-bump"),
  ],
};

/** The agent looks into one service after another, then writes its answer from what it found. */
const agent: Drawing = {
  behind: (
    <>
      {AGENT_CARDS.map((left) => (
        <rect key={left} x={left} y="22" width="30" height="30" rx="7" />
      ))}
      <path class="aa-faint" d="M21 32 L23.5 44 H32.5 L35 32 M21 32 H35" stroke-linejoin="round" />
      <path class="aa-faint" d="M68 31 L79 44 M73.5 37.5 L68 44" stroke-linecap="round" />
      <path class="aa-faint" d="M112 32 H128 M112 37 H128 M112 42 H128" stroke-linecap="round" />
    </>
  ),
  pieces: [
    ...AGENT_CARDS.map((left, index) => ({ name: "looked", left, top: 22, delay: index * 0.95 })),
    { name: "wrote", left: 22, top: 64, delay: 0, width: 104 },
    { name: "wrote", left: 22, top: 73, delay: 0.2, width: 70 },
    { name: "lens aa-face", left: 17, top: 26, delay: 0 },
  ],
};

/** The scenes by their service's key in the catalog, and the agent's. */
export const DRAWINGS: Record<string, Drawing> = {
  s3,
  lambda_functions: lambda,
  dynamodb,
  stepfunctions,
  apigateway,
  messaging,
  vpc,
  athena,
  bedrock_kb: bedrockKb,
  bedrock_chat: bedrockChat,
  opensearch,
  sagemaker_env: sagemaker,
  agent,
};
