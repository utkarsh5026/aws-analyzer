/**
 * The traffic on a map's wires (lib/traffic.ts), laid over them: dots going the way things go, more of them on a busier
 * wire, the refused ones bouncing off. They go for a few rounds once the map is on screen, then rest; pointing at the
 * map sets them going again. Each dot is an element of its own that the browser's compositor moves, so nothing is drawn
 * again while they do. None under reduced motion: the wires' colours say the same.
 */

import { useEffect, useRef } from "preact/hooks";
import { cappedFlows, coursesOf, type Flow } from "../lib/traffic";
import { prefersStillness } from "./stillness";

const ROUNDS = 4;
const SETTLE_MS = 900;
/** The share of the map on screen before its dots set off. */
const SEEN_ENOUGH = 0.35;

/** Lets a dot finish the round it's on, then stop. */
function finishRound(animation: Animation): void {
  const round = animation.effect?.getComputedTiming().currentIteration ?? 0;
  animation.effect?.updateTiming({ iterations: round + 1 });
}

function goOn(animation: Animation): void {
  animation.effect?.updateTiming({ iterations: Number.POSITIVE_INFINITY });
  animation.play();
}

/** What a map says of its dots, under it. */
export const TRAFFIC_WORDS = "dots show the traffic: point at the map to see it move again";

export function Traffic({ flows }: { flows: Flow[] }) {
  const layer = useRef<HTMLDivElement>(null);
  const courses = prefersStillness()
    ? []
    : cappedFlows(flows).flatMap((flow) =>
        coursesOf(flow).map((course, index) => ({ key: `${flow.key}|${index}`, course })),
      );
  const drawn = JSON.stringify(courses.map(({ key, course }) => [key, course.keyframes.at(-1), course.delay]));
  useEffect(() => {
    const element = layer.current;
    const map = element?.parentElement;
    if (!element || !map || !courses.length) return;
    const animations = [...element.children].map((dot, index) => {
      const { keyframes, duration, delay } = (courses[index] as (typeof courses)[number]).course;
      const animation = dot.animate(keyframes, { duration, delay: SETTLE_MS + delay, iterations: ROUNDS });
      animation.pause();
      return animation;
    });
    const watcher = new IntersectionObserver(
      ([entry]) => {
        for (const animation of animations) {
          if (animation.playState === "finished") continue;
          if (entry?.isIntersecting) animation.play();
          else animation.pause();
        }
      },
      { threshold: SEEN_ENOUGH },
    );
    watcher.observe(map);
    const onEnter = () => animations.forEach(goOn);
    const onLeave = () => animations.forEach(finishRound);
    map.addEventListener("pointerenter", onEnter);
    map.addEventListener("pointerleave", onLeave);
    return () => {
      watcher.disconnect();
      map.removeEventListener("pointerenter", onEnter);
      map.removeEventListener("pointerleave", onLeave);
      for (const animation of animations) animation.cancel();
    };
  }, [drawn]);
  return (
    <div ref={layer} class="aa-traffic" aria-hidden="true">
      {courses.map(({ key, course }) => (
        <i key={key} class={course.isRefused ? "aa-refused" : ""} />
      ))}
    </div>
  );
}
