/**
 * Nim explaining one thing in a bubble of its own, where a verdict would be too much: what a gate does, what a check
 * found, what a token says of itself. With the mascot off, the words stand alone beside a plain icon.
 */

import type { ComponentChildren } from "preact";
import type { Mood } from "../../lib/nim";
import { LiveNim } from "../nim/LiveNim";

const NIM_SIZE = 54;
const NOTE = "aa-nim-note tw:grid tw:grid-cols-[auto_minmax(0,1fr)] tw:items-start tw:gap-3.5 tw:mt-4";
const BUBBLE = [
  "tw:relative tw:min-w-0 tw:py-2.5 tw:px-3.5 tw:rounded-2xl tw:border tw:border-line-2 tw:bg-paper tw:text-[.88rem]",
  "tw:leading-normal tw:text-ink tw:before:absolute tw:before:top-[22px] tw:before:-left-[7px] tw:before:w-3",
  "tw:before:h-3 tw:before:rotate-45 tw:before:border-l tw:before:border-b tw:before:border-line-2 tw:before:bg-paper",
  "tw:motion-safe:[animation:aa-nim-puff_.25s_cubic-bezier(.2,1.2,.4,1)_backwards] tw:[transform-origin:0_28px]",
].join(" ");

export function NimNote({ mood, title, children }: { mood: Mood; title?: string; children: ComponentChildren }) {
  return (
    <div class={NOTE}>
      <LiveNim mood={mood} size={NIM_SIZE} />
      <div class={BUBBLE}>
        {title ? <b class="tw:block tw:font-semibold tw:mb-0.5">{title}</b> : null}
        {children}
      </div>
    </div>
  );
}
