/**
 * What each service's scene is made of, on a stage 200 by 110: a still drawing (an SVG behind, and for S3 one in
 * front), the pieces that move over it, and where Nim (ui/nim/Nim.tsx), who plays the lead in every one, starts from.
 * A piece is an HTML box, not an SVG shape, because a browser moves boxes on its compositor, so a scene stays smooth
 * while the page is busy reading a report. How each piece and Nim move is in styles/scenes.css, by their names; Nim
 * and the pieces it handles share one loop there, so what it does and what happens stay in step.
 */

import type { ComponentChildren } from "preact";

/** One moving piece: its name in scenes.css, where it rests, when it starts, and what's written on it. */
export interface Piece {
  name: string;
  left: number;
  top: number;
  delay?: number;
  width?: number;
  turn?: number;
  /** Which way it goes, for pieces that share one movement: how far it travels. */
  goX?: number;
  goY?: number;
  text?: string;
}

export interface Drawing {
  behind: ComponentChildren;
  pieces: Piece[];
  /** Where Nim's box is at the start, and what it carries, by its name in scenes.css. */
  nim: { left: number; top: number; carries?: string };
  front?: ComponentChildren;
}

const BURST = [
  [-15, -10],
  [0, -18],
  [15, -10],
  [17, 6],
  [-17, 6],
  [0, 15],
] as const;

/** A few dots thrown out from a point, `delay` seconds into the scene: a finish, or a bump. */
function burst(x: number, y: number, delay: number, look = ""): Piece[] {
  return BURST.map(([goX, goY]) => ({ name: `burst${look}`, left: x - 2, top: y - 2, delay, goX, goY }));
}

/** Nim dives into the bucket, rummages, and comes up with a file for the pile; three dives and the pile starts over. */
const s3: Drawing = {
  behind: (
    <>
      <path class="aa-faint" d="M150 103 H192" stroke-linecap="round" />
      <ellipse cx="88" cy="60" rx="33" ry="8" />
    </>
  ),
  nim: { left: 59, top: 2 },
  pieces: [
    { name: "file", left: 113, top: 22, delay: 0, goX: 44, goY: 60, turn: -8 },
    { name: "file aa-two", left: 113, top: 22, delay: 3, goX: 54, goY: 59, turn: 5 },
    { name: "file aa-three", left: 113, top: 22, delay: 6, goX: 49, goY: 50, turn: 14 },
    ...[-20, -6, 9, 22].map((goX, index) => ({
      name: "crumb",
      left: 86,
      top: 52,
      delay: index * 0.12,
      goX,
      goY: -22 - (index % 2) * 9,
    })),
  ],
  front: <path d="M55 60 L63 98 Q88 107 113 98 L121 60 Q88 77 55 60 Z" />,
};

const FUNCTION_TOPS = [8, 41, 74];
const LAMBDA_STOP_SECONDS = 2;

/** Nim flies from function to function and wakes each with a spark; it jumps, runs, and dozes off again. */
const lambda: Drawing = {
  behind: (
    <>
      {FUNCTION_TOPS.map((top) => (
        <path key={top} class="aa-faint" d={`M96 ${top + 14} H138`} stroke-dasharray="1 7" stroke-linecap="round" />
      ))}
      {FUNCTION_TOPS.map((top) => (
        <rect key={`box-${top}`} x="146" y={top} width="28" height="28" rx="7" />
      ))}
      {FUNCTION_TOPS.map((top) => (
        <path key={`lids-${top}`} class="aa-open" d={`M152 ${top + 14} q3 3.5 6 0 M162 ${top + 14} q3 3.5 6 0`} />
      ))}
    </>
  ),
  nim: { left: 26, top: 27 },
  pieces: [
    ...FUNCTION_TOPS.map((top, index) => ({
      name: "zap",
      left: 84,
      top: top + 5,
      delay: index * LAMBDA_STOP_SECONDS,
      goX: 52,
    })),
    ...FUNCTION_TOPS.map((top, index) => ({
      name: `lit${index ? " aa-asleep" : ""}`,
      left: 146,
      top,
      delay: index * LAMBDA_STOP_SECONDS,
      text: "λ",
    })),
    ...FUNCTION_TOPS.map((top, index) => ({
      name: `snore${index ? " aa-asleep" : ""}`,
      left: 179,
      top: top - 1,
      delay: index * LAMBDA_STOP_SECONDS,
      text: "z",
    })),
  ],
};

const WALK_SECONDS = 8;
const STATES = [
  [10, 68, 0, " aa-often"],
  [83, 44, 0.13, ""],
  [83, 91, 0.63, ""],
  [156, 68, 0.28, " aa-often"],
] as const;

/** Nim hops through a workflow, up one branch, then down the other, and somersaults at the end. */
const stepfunctions: Drawing = {
  behind: (
    <>
      <path
        class="aa-faint"
        d="M44 77 C64 77 62 53 83 53 M44 77 C64 77 62 100 83 100 M117 53 C138 53 136 77 156 77 M117 100 C138 100 136 77 156 77"
      />
      {STATES.map(([x, y]) => (
        <rect key={`${x}.${y}`} x={x} y={y} width="34" height="18" rx="6" />
      ))}
    </>
  ),
  nim: { left: -2, top: 22 },
  pieces: [
    ...STATES.map(([left, top, at, often]) => ({ name: `state${often}`, left, top, delay: at * WALK_SECONDS })),
    ...burst(173, 44, 0.33 * WALK_SECONDS),
  ],
};

/** Nim minds the gate: it lifts the bar for a caller who may come in, and shakes its head at one who may not. */
const apigateway: Drawing = {
  behind: (
    <>
      <path class="aa-faint" d="M4 94 H196" />
      <rect x="92" y="50" width="11" height="44" rx="3" />
      <rect x="156" y="62" width="36" height="32" rx="6" />
      <path class="aa-open" d="M163 71 H185 M163 78 H185 M163 85 H177" stroke-linecap="round" />
    </>
  ),
  nim: { left: 68, top: 4 },
  pieces: [
    { name: "request", left: 8, top: 74 },
    { name: "answer", left: 140, top: 74 },
    { name: "bar", left: 103, top: 54 },
    { name: "refused", left: 8, top: 74 },
    { name: "code", left: 48, top: 48, text: "403" },
    { name: "code aa-good", left: 124, top: 48, text: "200" },
  ],
};

const QUEUE_TOPS = [16, 70];

/** Nim the postman: it takes a message off the pile, drops it at one queue, then the next at the other. */
const messaging: Drawing = {
  behind: (
    <>
      <path
        class="aa-faint"
        d="M62 70 C90 70 96 30 134 30 M62 74 C90 74 100 84 134 84"
        stroke-dasharray="1 7"
        stroke-linecap="round"
      />
      <rect x="10" y="88" width="42" height="14" rx="3" />
      <path class="aa-open" d="M14 84 H48 M17 80 H45" stroke-linecap="round" />
      {QUEUE_TOPS.map((top) => (
        <path
          key={top}
          class="aa-open"
          d={`M196 ${top} H144 a4 4 0 0 0 -4 4 v20 a4 4 0 0 0 4 4 H196`}
          stroke-linecap="round"
        />
      ))}
    </>
  ),
  nim: { left: 2, top: 34, carries: "letter" },
  pieces: QUEUE_TOPS.map((top, index) => ({ name: "posted", left: 146, top: top + 8, delay: index * 3 })),
};

const TABLE_TOPS = [11, 34, 57, 80];

/** Nim holds a key up to the table's rows, and the item each key opens slides out. */
const dynamodb: Drawing = {
  behind: (
    <>
      {TABLE_TOPS.map((top) => (
        <g key={top}>
          <rect x="74" y={top} width="28" height="18" rx="4" />
          {[106, 134, 162].map((x) => (
            <rect key={x} class="aa-cell" x={x} y={top} width="24" height="18" rx="4" />
          ))}
        </g>
      ))}
    </>
  ),
  nim: { left: 4, top: 25, carries: "key" },
  pieces: [1, 3, 0].map((row, index) => ({
    name: "item",
    left: 74,
    top: TABLE_TOPS[row] ?? 0,
    delay: index * 1.8,
  })),
};

const COLUMNS = [0, 1, 2, 3, 4, 5, 6, 7];
const ROWS = [0, 1, 2];
const COLUMN_WIDTH = 22;
const FOUND_CELLS = [
  [1, 2],
  [2, 0],
  [4, 1],
  [5, 2],
  [6, 0],
] as const;
const SWEEP_STARTS = 0.25;
const SWEEP_PER_COLUMN = 0.32;

/** Nim sweeps its light over a table, column by column; the cells the query wants light up, and it's pleased. */
const athena: Drawing = {
  behind: (
    <>
      {COLUMNS.map((column) =>
        ROWS.map((row) => (
          <rect
            key={`${column}.${row}`}
            class="aa-cell"
            x={14 + column * COLUMN_WIDTH}
            y={56 + row * 17}
            width="18"
            height="13"
            rx="3"
          />
        )),
      )}
    </>
  ),
  nim: { left: -9, top: -4, carries: "beam" },
  pieces: FOUND_CELLS.map(([column, row]) => ({
    name: "found",
    left: 14 + column * COLUMN_WIDTH,
    top: 56 + row * 17,
    delay: SWEEP_STARTS + column * SWEEP_PER_COLUMN,
  })),
};

const VECTORS = [
  [14, 22],
  [30, 88],
  [24, 54],
  [182, 14],
  [188, 60],
  [168, 96],
  [46, 10],
  [122, 104],
  [152, 8],
] as const;
const NEIGHBOURS = [
  [54, 40, 8, 4],
  [140, 34, -9, 6],
  [62, 84, 8, -7],
  [138, 80, -8, -6],
] as const;

/** Nim asks its question into the space around it, and the vectors that are nearest come closer. */
const opensearch: Drawing = {
  behind: (
    <>
      {VECTORS.map(([x, y]) => (
        <circle key={`${x}.${y}`} class="aa-cell" cx={x} cy={y} r="4" />
      ))}
    </>
  ),
  nim: { left: 71, top: 25 },
  pieces: [
    { name: "ripple", left: 60, top: 15 },
    { name: "ripple", left: 60, top: 15, delay: 0.45 },
    ...NEIGHBOURS.map(([x, y, goX, goY], index) => ({
      name: "near",
      left: x - 6,
      top: y - 6,
      delay: 0.5 + index * 0.13,
      goX,
      goY,
    })),
  ],
};

const CHUNK_TOPS = [8, 34, 60, 86];

/** Nim reads a file's chunks with its glass, finds the passage, and brings it to the answer, where it's cited. */
const bedrockKb: Drawing = {
  behind: (
    <>
      <path d="M10 26 H34 L46 38 V86 H10 Z M34 26 V38 H46" stroke-linejoin="round" />
      <path class="aa-faint" d="M17 48 H38 M17 57 H38 M17 66 H32" stroke-linecap="round" />
      <path d="M150 32 H188 a6 6 0 0 1 6 6 V72 a6 6 0 0 1 -6 6 H164 L154 88 V78 H150 a6 6 0 0 1 -6 -6 V38 a6 6 0 0 1 6 -6 Z" />
      <path class="aa-faint" d="M153 44 H185 M153 53 H179" stroke-linecap="round" />
    </>
  ),
  nim: { left: 76, top: -10, carries: "passage" },
  pieces: [
    ...CHUNK_TOPS.map((top, index) => ({
      name: `chunk${index === 2 ? " aa-taken" : ""}`,
      left: 58,
      top,
      delay: index * 0.1,
      goX: -34,
      goY: 47 - top,
    })),
    { name: "cite", left: 170, top: 58, text: "[1]" },
  ],
};

/** A question arrives; Nim thinks it over and writes its answer, line by line. */
const bedrockChat: Drawing = {
  behind: <path class="aa-faint" d="M8 104 H192" stroke-linecap="round" />,
  nim: { left: 4, top: 45 },
  pieces: [
    { name: "asked", left: 112, top: 6 },
    { name: "reply", left: 64, top: 42 },
    { name: "dot", left: 76, top: 53 },
    { name: "dot", left: 86, top: 53, delay: 0.12 },
    { name: "dot", left: 96, top: 53, delay: 0.24 },
    { name: "line", left: 74, top: 51, width: 88, delay: 0 },
    { name: "line", left: 74, top: 61, width: 96, delay: 0.3 },
    { name: "line", left: 74, top: 71, width: 54, delay: 0.6 },
  ],
};

const EPOCHS = [
  [24, 44],
  [48, 64],
  [72, 77],
  [97, 84],
  [121, 89],
  [146, 92],
  [170, 94],
] as const;

/** Nim skis down a training job's loss curve, an epoch at a time, and jumps for joy where it levels out. */
const sagemaker: Drawing = {
  behind: (
    <>
      <path class="aa-faint" d="M10 8 V102 H192" stroke-linecap="round" stroke-linejoin="round" />
      <path
        class="aa-open"
        d={`M${EPOCHS.map(([x, y]) => `${x} ${y}`).join(" L")}`}
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </>
  ),
  nim: { left: -5, top: -2 },
  pieces: [
    ...EPOCHS.map(([x, y], index) => ({ name: "epoch", left: x - 3.5, top: y - 3.5, delay: 0.3 + index * 0.36 })),
    ...burst(172, 58, 2.9),
  ],
};

/** Nim carries a packet out of a subnet: it bumps into the wall, finds the route through, and gets to the internet. */
const vpc: Drawing = {
  behind: (
    <>
      <rect class="aa-dashed" x="6" y="8" width="112" height="96" rx="9" />
      <path d="M118 8 V20 M118 50 V104" stroke-width="5" stroke-linecap="round" />
      <path class="aa-faint" d="M122 35 H146" stroke-dasharray="1 7" stroke-linecap="round" />
      <circle cx="168" cy="38" r="21" />
      <path class="aa-faint" d="M147 38 H189 M168 17 C155 27 155 49 168 59 C181 49 181 27 168 17" />
    </>
  ),
  nim: { left: 8, top: 44, carries: "packet" },
  pieces: [...burst(114, 74, 0.94, " aa-bump"), ...burst(168, 38, 3.6)],
};

const AGENT_CARDS = [24, 88, 152];

/** Nim looks into one service after another through its glass, then writes the answer from what it found. */
const agent: Drawing = {
  behind: (
    <>
      {AGENT_CARDS.map((left) => (
        <rect key={left} x={left} y="16" width="34" height="32" rx="7" />
      ))}
      <path class="aa-faint" d="M33 26 L35.5 39 H46.5 L49 26 M33 26 H49" stroke-linejoin="round" />
      <path class="aa-faint" d="M99 25 L111 39 M105 32 L99 39" stroke-linecap="round" />
      <path class="aa-faint" d="M161 26 H177 M161 32 H177 M161 38 H177" stroke-linecap="round" />
    </>
  ),
  nim: { left: 4, top: 2 },
  pieces: [
    ...AGENT_CARDS.map((left, index) => ({ name: "looked", left, top: 16, delay: index * 1.15 })),
    { name: "wrote", left: 24, top: 82, delay: 0, width: 150 },
    { name: "wrote aa-second", left: 24, top: 95, delay: 0, width: 108 },
  ],
};

const LOG_ROW_TOPS = [20, 36, 52, 68, 84];
const LOG_ROW_WIDTHS = [70, 54, 78, 46, 66];
const FAILED_LINE = 3;

/** Nim runs its light down lines from three places as they're written; the one that failed lights up. */
const cloudwatchLogs: Drawing = {
  behind: (
    <>
      <rect x="82" y="8" width="112" height="94" rx="9" />
      {LOG_ROW_TOPS.map((top, index) => (
        <g key={top}>
          <circle class="aa-cell" cx="94" cy={top + 2} r="3" />
          <path
            class="aa-faint"
            d={`M104 ${top + 2} h${LOG_ROW_WIDTHS[index] ?? 0}`}
            stroke-width="4"
            stroke-linecap="round"
          />
        </g>
      ))}
    </>
  ),
  nim: { left: 6, top: 2 },
  pieces: LOG_ROW_TOPS.map((top, index) => ({
    name: index === FAILED_LINE ? "logline aa-failed" : "logline",
    left: 102,
    top,
    delay: index * 0.5,
    width: LOG_ROW_WIDTHS[index] ?? 0,
  })),
};

const DECK_CRATES = [102, 128];

/** Nim the dock hand carries a container from the quay to the ship, sets it down beside the others, and goes back. */
const ecs: Drawing = {
  behind: (
    <>
      <path class="aa-faint" d="M4 84 H62 M12 84 V102 M54 84 V102" stroke-linecap="round" />
      <path d="M90 78 H192 L182 98 H100 Z" stroke-linejoin="round" />
      {DECK_CRATES.map((left) => (
        <g key={left}>
          <rect x={left} y="63" width="24" height="14" rx="2.5" />
          <path class="aa-faint" d={`M${left + 8} 66 V74 M${left + 16} 66 V74`} stroke-linecap="round" />
        </g>
      ))}
      <path class="aa-faint" d="M74 104 q7 -5 14 0 t14 0 t14 0 t14 0 t14 0 t14 0 t14 0 t14 0" stroke-linecap="round" />
    </>
  ),
  nim: { left: 6, top: 15, carries: "crate" },
  pieces: [{ name: "stowed", left: 154, top: 63 }, ...burst(166, 60, 2.45)],
};

/** Nim the doorkeeper carries a key to the lock, turns it, and the shackle springs up; then it locks it again. */
const iam: Drawing = {
  behind: (
    <>
      <path class="aa-faint" d="M6 103 H194" stroke-linecap="round" />
      <rect x="132" y="56" width="50" height="42" rx="6" />
      <circle cx="157" cy="73" r="5" />
      <path d="M157 78 V86" stroke-linecap="round" />
    </>
  ),
  nim: { left: 14, top: 34, carries: "badge" },
  pieces: [{ name: "shackle", left: 142, top: 32 }, ...burst(157, 40, 2.6)],
};

/** Nim glues two halves of a pipe: it slides the loose one over from the right, holds it on, and data runs through. */
const glue: Drawing = {
  behind: (
    <>
      <path class="aa-faint" d="M6 103 H194" stroke-linecap="round" />
      <rect x="8" y="74" width="74" height="22" rx="4" />
      <path class="aa-faint" d="M18 74 V96 M72 74 V96" stroke-linecap="round" />
    </>
  ),
  nim: { left: 112, top: 6 },
  pieces: [
    { name: "pipe", left: 84, top: 74 },
    { name: "drop", left: 79, top: 81 },
    ...[0, 0.18, 0.36].map((delay) => ({ name: "record", left: 14, top: 82, delay })),
  ],
};

/** Nim tosses rows into a database's drum, a band of it filling with each, then leans over to see how much room is left. */
const rds: Drawing = {
  behind: (
    <>
      <path class="aa-faint" d="M6 104 H194" stroke-linecap="round" />
      <ellipse cx="146" cy="42" rx="32" ry="8" />
      <path d="M114 42 V94 C114 105 178 105 178 94 V42" stroke-linecap="round" />
    </>
  ),
  nim: { left: 20, top: 36 },
  pieces: [
    ...[84, 69, 54].map((top, place) => ({ name: "level", left: 116, top, delay: place * 0.8 })),
    ...[0, 0.8, 1.6].map((delay) => ({ name: "row", left: 56, top: 44, delay })),
  ],
};

/** Nim fills a warehouse shelf: a slab of data lands with each bounce, then a query's beam reads down across them. */
const redshift: Drawing = {
  behind: (
    <>
      <path class="aa-faint" d="M6 104 H194" stroke-linecap="round" />
      <path d="M116 34 V104 M180 34 V104" stroke-linecap="round" />
      <path class="aa-faint" d="M116 58 H180 M116 80 H180" stroke-linecap="round" />
    </>
  ),
  nim: { left: 24, top: 36 },
  pieces: [
    ...[88, 64, 42].map((top, place) => ({ name: "slab", left: 126, top, delay: place * 0.8 })),
    { name: "beam", left: 128, top: 42 },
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
  cloudwatch_logs: cloudwatchLogs,
  ecs,
  glue,
  rds,
  redshift,
  iam,
  bedrock_kb: bedrockKb,
  bedrock_chat: bedrockChat,
  opensearch,
  sagemaker_env: sagemaker,
  agent,
};
