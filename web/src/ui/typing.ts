/**
 * Text that types itself out (lib/typing.ts's timing): the running call above a report, once per run, and a search
 * box's placeholder going through what the box takes. Under reduced motion, the text is there at once.
 */

import { useEffect, useState } from "preact/hooks";
import { characterDelay, charactersPerStep, placeholderFrames } from "../lib/typing";

const typedAlready = new Set<string>();

function isStill(): boolean {
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** What's shown of a text typing itself out, and whether it's all there. `key` names this showing: a text already
 * typed under the same key (a tab shown again, a redraw) is shown whole. */
export function useTyped(text: string, key: string): { shown: string; isTyped: boolean } {
  const [count, setCount] = useState(() => (typedAlready.has(key) || isStill() ? text.length : 0));
  useEffect(() => {
    if (count >= text.length) {
      typedAlready.add(key);
      return;
    }
    const step = charactersPerStep(text.length);
    const timer = setTimeout(() => setCount(Math.min(text.length, count + step)), characterDelay(text.length));
    return () => clearTimeout(timer);
  }, [count, text, key]);
  return { shown: text.slice(0, count), isTyped: count >= text.length };
}

/** A placeholder that types each phrase in turn, holds it and takes it back; the first phrase, still, under reduced
 * motion or while `isPaused` (the box has text, so no placeholder shows). */
export function useTypedPlaceholder(phrases: string[], isPaused: boolean): string {
  const [text, setText] = useState(phrases[0] ?? "");
  const joined = phrases.join("\n");
  useEffect(() => {
    if (isPaused || phrases.length < 2 || isStill()) return;
    const phraseAt = (place: number) => phrases[place % phrases.length] ?? "";
    let phrase = 0;
    let frames = placeholderFrames(phraseAt(0), phraseAt(0), phraseAt(1));
    let frame = 0;
    let timer = 0;
    const show = () => {
      if (frame >= frames.length) {
        phrase += 1;
        frames = placeholderFrames(phraseAt(phrase - 1), phraseAt(phrase), phraseAt(phrase + 1));
        frame = 0;
      }
      const shown = frames[frame];
      frame += 1;
      if (!shown) return;
      setText(shown.text);
      timer = window.setTimeout(show, shown.waitMs);
    };
    show();
    return () => {
      clearTimeout(timer);
      setText(phraseAt(0));
    };
  }, [joined, isPaused]);
  return text;
}
