/**
 * A database's drum as a gauge: filled as far as a limit is used, its rim the most it may use. `Drum` is the shape alone,
 * for a chart that shares its scale; `Tank` is one on its own.
 */

const RIM = 0.13;

interface DrumProps {
  x: number;
  top: number;
  width: number;
  height: number;
  /** How much of it is used, 0 to 1. */
  share: number;
  isOff: boolean;
}

/** The drum, its rim's middle at `top` and its base's at `top + height`. */
export function Drum({ x, top, width, height, share, isOff }: DrumProps) {
  const [radius, tilt] = [width / 2, width * RIM];
  const [middle, base] = [x + radius, top + height];
  const level = base - Math.min(share, 1) * height;
  const colour = isOff ? "var(--bad)" : "var(--accent)";
  const body = `M${x},${level} V${base} A${radius},${tilt} 0 0 0 ${x + width},${base} V${level} Z`;
  return (
    <g>
      <path
        d={`M${x},${top} V${base} A${radius},${tilt} 0 0 0 ${x + width},${base} V${top}`}
        fill="var(--paper-2)"
        stroke="var(--line-2)"
      />
      <g class="tw:[transform-box:fill-box] tw:[transform-origin:50%_100%] tw:motion-safe:[animation:aa-grow-up_.9s_cubic-bezier(.2,.7,.2,1)_both]">
        <path d={body} fill={`color-mix(in srgb, ${colour} 62%, var(--surface))`} />
        <ellipse
          cx={middle}
          cy={level}
          rx={radius}
          ry={tilt}
          fill={`color-mix(in srgb, ${colour} 36%, var(--surface))`}
        />
      </g>
      <ellipse cx={middle} cy={top} rx={radius} ry={tilt} fill="none" stroke="var(--line-2)" stroke-width="1.5" />
    </g>
  );
}

const WIDTH = 58;
const HEIGHT = 74;
const EDGE = 10;

export function Tank({ share, isOff }: { share: number; isOff: boolean }) {
  return (
    <svg width={WIDTH + 2} height={HEIGHT + 2 * EDGE} aria-hidden="true">
      <Drum x={1} top={EDGE} width={WIDTH} height={HEIGHT} share={share} isOff={isOff} />
    </svg>
  );
}
