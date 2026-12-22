/**
 * Time as a replay plays it: something that really took a second or two hours, played in a few seconds. Long stretches
 * are shortened and short ones held long enough to see, so each moment has its real time and the time it's played at,
 * and the clock beside a replay always reads the real one.
 */

/** A moment of what happened, and when the replay gets to it (`arrives`) and leaves it (`leaves`): something travels between. */
export interface Moment {
  /** Seconds after the start. */
  real: number;
  arrives: number;
  leaves: number;
}

/** The whole of a replay's time, in the order it happened. */
export interface Timeline {
  moments: Moment[];
  /** How long it plays, in milliseconds. */
  length: number;
}

interface Pace {
  /** How long everything would play for at one steady speed. */
  steady: number;
  longestStretch: number;
  shortestStretch: number;
  travel: number;
  longest: number;
}

const PACE: Pace = { steady: 9000, longestStretch: 2200, shortestStretch: 60, travel: 480, longest: 24_000 };
const LEAST_STAY = 320;

/** The real moments (seconds) as a timeline; `entries` are the ones something travels to, each given time to get there. */
export function timelineOf(times: number[], entries: Set<number>, total: number): Timeline {
  const ordered = [...new Set(times)].sort((a, b) => a - b);
  const moments: Moment[] = [];
  let played = 0;
  for (const [index, real] of ordered.entries()) {
    const arrives = played;
    const isEntry = entries.has(real);
    const leaves = arrives + (isEntry ? PACE.travel : 0);
    moments.push({ real, arrives, leaves });
    const next = ordered[index + 1];
    if (next === undefined) {
      played = leaves;
      break;
    }
    const steady = total > 0 ? ((next - real) / total) * PACE.steady : 0;
    const least = isEntry ? LEAST_STAY : PACE.shortestStretch;
    played = leaves + Math.min(PACE.longestStretch, Math.max(least, steady));
  }
  return hurried({ moments, length: played });
}

/** The same timeline, all of it faster when it would play for longer than anyone watches. */
function hurried(timeline: Timeline): Timeline {
  if (timeline.length <= PACE.longest) return timeline;
  const speed = PACE.longest / timeline.length;
  return {
    length: PACE.longest,
    moments: timeline.moments.map((moment) => ({
      real: moment.real,
      arrives: moment.arrives * speed,
      leaves: moment.leaves * speed,
    })),
  };
}

/** The moment at a real time the timeline was made from. */
export function momentAt(timeline: Timeline, real: number): Moment {
  const found = timeline.moments.find((moment) => moment.real === real);
  return found ?? { real, arrives: 0, leaves: 0 };
}

/** The real seconds at a place in the replay: they stand still while something travels. */
export function realAt(timeline: Timeline, at: number): number {
  let before: Moment | undefined;
  for (const moment of timeline.moments) {
    if (at < moment.arrives) {
      if (!before) return moment.real;
      const share = (at - before.leaves) / (moment.arrives - before.leaves || 1);
      return before.real + (moment.real - before.real) * Math.max(0, share);
    }
    before = moment;
  }
  return before?.real ?? 0;
}

export type Point = [number, number];

/** A share of a journey, 0 to 1, slow at both ends. */
export function eased(share: number): number {
  const kept = Math.min(1, Math.max(0, share));
  return kept < 0.5 ? 2 * kept * kept : 1 - (2 - 2 * kept) ** 2 / 2;
}

/** The point a share of the way along a line through its corners. */
export function along(points: Point[], share: number): Point {
  const first = points[0] ?? [0, 0];
  const lengths = points.slice(1).map((point, index) => {
    const from = points[index] as Point;
    return Math.hypot(point[0] - from[0], point[1] - from[1]);
  });
  let left = lengths.reduce((sum, length) => sum + length, 0) * Math.min(1, Math.max(0, share));
  for (const [index, length] of lengths.entries()) {
    const from = points[index] as Point;
    const to = points[index + 1] as Point;
    if (left <= length) {
      const part = length ? left / length : 1;
      return [from[0] + (to[0] - from[0]) * part, from[1] + (to[1] - from[1]) * part];
    }
    left -= length;
  }
  return points.at(-1) ?? first;
}
