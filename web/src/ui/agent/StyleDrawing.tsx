/**
 * A page style as a small drawing: its header, a title, a row of bars with the worst one marked, and lines of text,
 * placed and coloured as the style places and colours them. Always drawn as on a light page.
 */

type Box = [left: number, top: number, width: number, height: number, colour: string];

interface Sketch {
  ground: string;
  boxes: Box[];
  bars: { left: number; bottom: number; width: number; colour: string; worst: string; line?: string };
}

const BARS = [9, 12, 8, 14, 10, 27, 17];
const WORST = 5;
const SKETCHES: Record<string, Sketch> = {
  ember: {
    ground: "#fffdf9",
    boxes: [
      [0, 0, 130, 48, "#2b1f18"],
      [10, 8, 56, 5, "#f7ecdf"],
      [10, 55, 70, 2.4, "#b3a797"],
      [10, 62, 50, 2.4, "#b3a797"],
    ],
    bars: { left: 10, bottom: 44, width: 12, colour: "#a88368", worst: "#ff8f5e" },
  },
  newspaper: {
    ground: "#ffffff",
    boxes: [
      [34, 7, 62, 8, "#141414"],
      [34, 56, 62, 2.4, "#8d8d88"],
      [34, 62, 62, 2.4, "#8d8d88"],
      [34, 68, 40, 2.4, "#8d8d88"],
    ],
    bars: { left: 34, bottom: 50, width: 7, colour: "#c4c4bf", worst: "#c01f2e" },
  },
  compact: {
    ground: "#ededea",
    boxes: [
      [6, 5, 118, 38, "#ffffff"],
      [6, 47, 72, 22, "#ffffff"],
      [82, 47, 42, 22, "#ffffff"],
      [12, 11, 40, 4, "#1b1d1c"],
      [12, 53, 50, 2.4, "#a5aaa6"],
      [12, 59, 58, 2.4, "#a5aaa6"],
      [88, 53, 30, 2.4, "#a5aaa6"],
      [88, 59, 24, 2.4, "#a5aaa6"],
    ],
    bars: { left: 66, bottom: 39, width: 6, colour: "#b9bfbb", worst: "#0a7480" },
  },
  "big-screen": {
    ground: "#ffffff",
    boxes: [
      [0, 0, 130, 54, "#1b35a8"],
      [10, 7, 92, 12, "#ffffff"],
      [10, 60, 80, 7, "#101014"],
    ],
    bars: { left: 10, bottom: 50, width: 14, colour: "#8c9be0", worst: "#ffffff" },
  },
  print: {
    ground: "#d6d6d3",
    boxes: [
      [30, 4, 70, 70, "#ffffff"],
      [38, 9, 40, 4, "#000000"],
      [38, 51, 54, 2.2, "#777777"],
      [38, 57, 54, 2.2, "#777777"],
      [38, 63, 34, 2.2, "#777777"],
    ],
    bars: { left: 38, bottom: 45, width: 5.6, colour: "#ffffff", worst: "#000000", line: "#000000" },
  },
};
const BAR_GAP = 1.6;

export function StyleDrawing({ style }: { style: string }) {
  const sketch = SKETCHES[style];
  if (!sketch) return null;
  const { bars } = sketch;
  return (
    <svg viewBox="0 0 130 74" class="tw:block tw:w-full tw:h-auto" aria-hidden="true">
      <rect width="130" height="74" fill={sketch.ground} />
      {sketch.boxes.map(([x, y, width, height, colour]) => (
        <rect key={`${x}-${y}`} x={x} y={y} width={width} height={height} fill={colour} />
      ))}
      {BARS.map((tall, at) => (
        <rect
          key={at}
          x={bars.left + at * (bars.width + BAR_GAP)}
          y={bars.bottom - tall}
          width={bars.width}
          height={tall}
          fill={at === WORST ? bars.worst : bars.colour}
          stroke={bars.line}
          stroke-width={bars.line ? 0.8 : 0}
        />
      ))}
    </svg>
  );
}
