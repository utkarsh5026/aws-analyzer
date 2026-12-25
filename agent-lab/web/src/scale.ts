/** The board's time axis. Pure. */

const SHORTEST = 10;
const STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1200, 1800];
const MOST_TICKS = 8;

export interface Scale {
  /** The seconds the whole width stands for. */
  span: number;
  ticks: number[];
}

/** An axis that holds `seconds`, with a little room ahead of now while the test runs. */
export function scaleFor(seconds: number, isRunning: boolean): Scale {
  const span = isRunning ? Math.max(SHORTEST, seconds * 1.12) : Math.max(1, seconds);
  const step = STEPS.find((each) => span / each <= MOST_TICKS) ?? 3600;
  const ticks = Array.from({ length: Math.floor(span / step) }, (_, i) => (i + 1) * step);
  return { span, ticks: ticks.filter((tick) => tick < span * 0.97) };
}

/** Where a stretch of time sits on the axis, as CSS. */
export function placed(scale: Scale, from: number, to: number): { left: string; width: string } {
  const percent = (seconds: number) => `${((100 * seconds) / scale.span).toFixed(3)}%`;
  return { left: percent(from), width: percent(Math.max(0, to - from)) };
}

export function tickLabel(seconds: number): string {
  const rest = seconds % 60;
  if (seconds < 60) return `${seconds}s`;
  return rest ? `${Math.floor(seconds / 60)}m${rest}s` : `${seconds / 60}m`;
}
