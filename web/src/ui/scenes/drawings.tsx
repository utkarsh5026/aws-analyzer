/**
 * What each service's scene is made of: a still drawing (an SVG behind, and for S3 one in front) and the pieces that
 * move over it. A piece is an HTML box, not an SVG shape, because a browser moves boxes on its compositor, so a scene
 * stays smooth while the page is busy reading a report. How each piece moves is in styles/scenes.css, by its name.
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

/** Files drop into the bucket and sink in; the bucket gives a little as each lands. */
const s3: Drawing = {
  behind: <ellipse cx="74" cy="42" rx="28" ry="7" />,
  pieces: [
    { name: "file", left: 55, top: 24, delay: 0, turn: -9 },
    { name: "file aa-two", left: 67, top: 20, delay: 0.7, turn: 3 },
    { name: "file aa-three", left: 79, top: 25, delay: 1.4, turn: 10 },
  ],
  front: <path d="M46 42 L53 75 Q74 83 95 75 L102 42 Q74 56 46 42 Z" />,
};

/** Events leave one source and each wakes a function of its own, which lights up, runs and goes quiet. */
const lambda: Drawing = {
  behind: (
    <>
      {LAMBDA_ROWS.map((top) => (
        <path key={top} class="aa-faint" d={`M38 42 C68 42 70 ${top + 12} 98 ${top + 12}`} />
      ))}
      {LAMBDA_ROWS.map((top) => (
        <rect key={`box-${top}`} x="100" y={top} width="24" height="24" rx="6" />
      ))}
      <circle cx="24" cy="42" r="13" />
      <path class="aa-solid" d="M26 33 L18 44 H23.5 L22 51 L30 40 H24.5 Z" />
    </>
  ),
  pieces: LAMBDA_ROWS.flatMap((top, index) => [
    { name: "event", left: 36, top: 38, delay: index * 0.6, goX: 62, goY: top + 12 - 42 },
    { name: "lit", left: 100, top, delay: index * 0.6, text: "λ" },
  ]),
};

/** A token walks the workflow, by one branch and then the other; each state lights as it's reached. */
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
    { name: "token", left: 13, top: 38, delay: 0, goY: -23 },
    { name: "token", left: 13, top: 38, delay: 2, goY: 23 },
  ],
};

/** Requests pass the gate and answers come back; one is turned away. */
const apigateway: Drawing = {
  behind: (
    <>
      <path class="aa-faint" d="M34 32 H114 M34 46 H114" />
      <rect x="8" y="24" width="24" height="32" rx="5" />
      <path class="aa-open" d="M8 32 H32" />
      <path d="M66 74 V26 Q74 10 82 26 V74" />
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
  ],
};

/** One message published, a copy to every queue, each moving up its line until it's read. */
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
  ]),
};

/** A key goes straight to its item, wherever it is in the table: no reading the rows before it. */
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
    { name: "key", left: 12, top: 37, delay: 0 },
  ],
};

/** The scan passes over every column, and what the query asked for stays lit behind it. */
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
  ],
};

/** The question lands among the vectors, looks around it, and its nearest neighbours light up. */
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
    ...NEIGHBOURS.map(([x, y], index) => ({ name: "near", left: x - 5, top: y - 5, delay: 0.55 + index * 0.13 })),
    { name: "question", left: 69, top: 41, delay: 0 },
  ],
};

/** A document is cut into chunks, and one of them becomes the source an answer cites. */
const bedrockKb: Drawing = {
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
    { name: "passage", left: 58, top: 36, delay: 0, goX: 54, goY: 11 },
    { name: "cite", left: 112, top: 46, delay: 0, text: "[1]" },
  ],
};

/** A question, a moment's thought, and the answer written out. */
const bedrockChat: Drawing = {
  behind: (
    <>
      <path d="M18 32 H96 Q104 32 104 40 V66 Q104 74 96 74 H22 L12 80 V40 Q12 32 18 32 Z" stroke-linejoin="round" />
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
  ],
};

/** A model training: the loss comes down, epoch by epoch, while the job's bar fills. */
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
  ],
};

/** Packets leave the private subnet through the NAT gateway to the internet; one from outside stops at the wall. */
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
    { name: "packet", left: 28, top: 24, delay: 0, goY: 14 },
    { name: "packet", left: 28, top: 53, delay: 1.3, goY: -15 },
    { name: "stopped", left: 124, top: 62, delay: 0.6 },
  ],
};

/** The scenes by their service's key in the catalog. */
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
};
