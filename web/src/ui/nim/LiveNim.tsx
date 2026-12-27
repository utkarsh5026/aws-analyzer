/**
 * Nim where it has something to say (a verdict, an error, an empty place): it drops in, its eyes follow the pointer, and a click pets it, so it laughs
 * for a moment and then goes back to how things are. Its weather never changes with the petting, since that's what it's
 * there to say. At rest it makes a small gesture now and then (idle.ts); under reduced motion only the petted face
 * shows, and with the mascot off a plain icon stands in its place.
 */

import { useEffect, useRef, useState } from "preact/hooks";
import type { Mood } from "../../lib/nim";
import { gazeTowards } from "../../lib/nim";
import { mascotShown } from "../../state";
import { prefersStillness } from "../stillness";
import { useIdle } from "./idle";
import { MoodIcon } from "./MoodIcon";
import { Nim } from "./Nim";

const PETTED_MS = 1500;

/** Turns the eyes in `box` towards the pointer, wherever on the page it is. */
function useGaze(box: { current: HTMLElement | null }) {
  useEffect(() => {
    if (prefersStillness()) return;
    const look = (event: PointerEvent) => {
      if (!box.current) return;
      const { left, top, width, height } = box.current.getBoundingClientRect();
      const gaze = gazeTowards(event.clientX - left - width / 2, event.clientY - top - height / 2);
      box.current.style.setProperty("--aa-gaze-x", `${gaze.x}%`);
      box.current.style.setProperty("--aa-gaze-y", `${gaze.y}%`);
    };
    window.addEventListener("pointermove", look, { passive: true });
    return () => window.removeEventListener("pointermove", look);
  }, [box]);
}

interface LiveNimProps {
  mood: Mood;
  size: number;
  /** It's saying something: its mouth moves and it nods along. */
  isTalking?: boolean;
}

function Lively({ mood, size, isTalking }: LiveNimProps) {
  const box = useRef<HTMLSpanElement>(null);
  const [isPetted, setPetted] = useState(false);
  useGaze(box);
  useIdle(box, mood);
  useEffect(() => {
    if (!isPetted) return;
    const calm = window.setTimeout(() => setPetted(false), PETTED_MS);
    return () => window.clearTimeout(calm);
  }, [isPetted]);
  return (
    <span
      ref={box}
      class={`aa-live-nim${isTalking ? " aa-talking" : ""}`}
      aria-hidden="true"
      onPointerDown={() => setPetted(true)}
    >
      <Nim mood={mood} size={size} isPetted={isPetted} isSettled />
    </span>
  );
}

export function LiveNim(props: LiveNimProps) {
  return mascotShown.value ? <Lively {...props} /> : <MoodIcon mood={props.mood} />;
}
