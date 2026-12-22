/**
 * A long report in parts: its parts as tabs above it, each with its warnings counted, so the report keeps the page's
 * whole width; the part picked under them, and under it the way to the next part and the report's next steps, so
 * nothing needs a long scroll. ← → (and ↑ ↓) move through the tabs. The reader can switch to one long page instead,
 * and the page remembers which.
 */

import { signal } from "@preact/signals";
import { ArrowRight } from "lucide-preact";
import type { ComponentChildren } from "preact";
import { useState } from "preact/hooks";
import type { Block } from "../api/types";
import { Icon } from "../ui/Icon";
import { GHOST } from "../ui/look";
import { useGlide } from "../ui/motion";
import type { Section } from "./sections";

const B_VIEWSWITCH = [
  "aa-b-viewswitch tw:[.aa-b-partnav_&]:mt-0 tw:[.aa-b-partnav_&]:mr-0 tw:[.aa-b-partnav_&]:mb-1.5",
  "tw:[.aa-b-partnav_&]:ml-auto tw:[.aa-b-report_>_&]:[float:right]",
  "tw:[.aa-b-report_>_&:is(html_*)]:mt-3.5 tw:[.aa-b-report_>_&:is(html_*)]:mr-0",
  "tw:[.aa-b-report_>_&:is(html_*)]:mb-0 tw:[.aa-b-report_>_&:is(html_*)]:ml-3",
].join(" ");
const B_PARTLIST = [
  "aa-b-partlist tw:flex tw:flex-1 tw:flex-wrap tw:gap-0.5 tw:min-w-0 tw:[&_button]:flex",
  "tw:[&_button]:items-center tw:[&_button]:gap-1.5 tw:[&_button]:-mb-[1px] tw:[&_button]:py-[7px]",
  "tw:[&_button]:px-3 tw:[&_button]:border-0 tw:[&_button]:border-b-2",
  "tw:[&_button]:border-b-transparent tw:[&_button]:[background:none] tw:[&_button]:text-muted",
  "tw:[&_button]:[font-style:inherit] tw:[&_button]:[font-variant:inherit]",
  "tw:[&_button]:[font-weight:inherit] tw:[&_button]:[font-family:inherit] tw:[&_button]:text-[.88rem]",
  "tw:[&_button]:leading-[1.35] tw:[&_button]:whitespace-nowrap tw:[&_button]:cursor-pointer",
  "tw:[&_button:hover]:text-ink tw:[&_button]:relative tw:[&_button.aa-on]:text-ink",
  "tw:[&_button.aa-on::after]:absolute tw:[&_button.aa-on::after]:[content:'']",
  "tw:[&_button.aa-on::after]:inset-x-0 tw:[&_button.aa-on::after]:-bottom-0.5",
  "tw:[&_button.aa-on::after]:h-0.5 tw:[&_button.aa-on::after]:bg-accent",
  "tw:[&_button.aa-on::after]:[transform-origin:0_0] tw:[&_button.aa-on]:font-semibold",
].join(" ");
const B_PARTWARN = [
  "aa-b-partwarn tw:flex-none tw:min-w-5 tw:py-0 tw:px-1.5 tw:border tw:border-warn tw:rounded-full",
  "tw:text-warn tw:text-[.72rem] tw:font-semibold tw:leading-[1.5] tw:text-center",
].join(" ");
const B_PARTNAV = [
  "aa-b-partnav tw:flex tw:flex-wrap tw:items-end tw:gap-[4px_12px] tw:mb-4 tw:border-b",
  "tw:border-b-line",
].join(" ");
const B_PART = [
  "aa-b-part tw:min-w-0 tw:overflow-x-auto tw:[&:is(html_*)_[role='tabpanel']_>_*_+_*]:mt-3.5",
  "tw:[&:is(html_*)_[role='tabpanel']:focus-visible]:[outline:none]",
].join(" ");
const B_NEXTPART = [
  "aa-b-nextpart tw:block tw:[&:is(html_*)]:mt-4 tw:[&:is(html_*)]:mr-0 tw:[&:is(html_*)]:mb-1",
  "tw:[&:is(html_*)]:ml-auto",
].join(" ");

const PART_IN = "tw:motion-safe:[animation:aa-rise_.28s_cubic-bezier(.2,.8,.2,1)]";

const VIEW_KEY = "aa-report-view";

/** How reports are laid out: in parts with a list beside them, or as one long page. */
export type ReportViewMode = "parts" | "page";

function savedMode(): ReportViewMode {
  try {
    return localStorage.getItem(VIEW_KEY) === "page" ? "page" : "parts";
  } catch {
    return "parts";
  }
}

export const reportViewMode = signal<ReportViewMode>(savedMode());

/** Lays every report out as `mode` from now on, and remembers it. */
export function setReportViewMode(mode: ReportViewMode) {
  reportViewMode.value = mode;
  try {
    localStorage.setItem(VIEW_KEY, mode);
  } catch {
    return;
  }
}

/** The button that switches between parts and one page. */
export function ViewSwitch({ mode }: { mode: ReportViewMode }) {
  const other: ReportViewMode = mode === "parts" ? "page" : "parts";
  return (
    <button type="button" class={`${GHOST} ${B_VIEWSWITCH}`} onClick={() => setReportViewMode(other)}>
      {other === "page" ? "Show as one page" : "Show in parts"}
    </button>
  );
}

interface ListProps {
  sections: Section[];
  picked: number;
  onPick: (index: number) => void;
}

function PartList({ sections, picked, onPick }: ListProps) {
  const list = useGlide<HTMLDivElement>();
  const move = (event: KeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
    if (step === undefined) return;
    event.preventDefault();
    const index = (picked + step + sections.length) % sections.length;
    onPick(index);
    list.current?.querySelectorAll<HTMLButtonElement>("[role=tab]")[index]?.focus();
  };
  return (
    <div ref={list} class={B_PARTLIST} role="tablist" aria-orientation="horizontal" onKeyDown={move}>
      {sections.map((section, index) => (
        <button
          key={section.key}
          type="button"
          role="tab"
          aria-selected={index === picked}
          tabIndex={index === picked ? 0 : -1}
          class={index === picked ? "aa-on" : ""}
          onClick={() => onPick(index)}
        >
          <span class="aa-b-partname tw:min-w-0">{section.label}</span>
          {section.warnings ? <span class={B_PARTWARN}>{section.warnings}</span> : null}
        </button>
      ))}
    </div>
  );
}

interface PartsProps {
  sections: Section[];
  next: Block[];
  draw: (blocks: Block[]) => ComponentChildren;
}

/** The report's parts, one shown at a time under their tabs, with its next steps under the part. */
export function Parts({ sections, next, draw }: PartsProps) {
  const [pickedKey, setPickedKey] = useState(sections[0]?.key ?? "");
  const found = sections.findIndex((section) => section.key === pickedKey);
  const picked = Math.max(found, 0);
  const section = sections[picked];
  const following = sections[picked + 1];
  const pick = (index: number) => setPickedKey(sections[index]?.key ?? "");
  return (
    <div class="aa-b-parts tw:[&:is(html_*)]:mt-4.5">
      <nav class={B_PARTNAV} aria-label="Parts of this report">
        <PartList sections={sections} picked={picked} onPick={pick} />
        <ViewSwitch mode="parts" />
      </nav>
      <div class={B_PART}>
        <div key={section?.key} class={PART_IN} role="tabpanel" aria-label={section?.label}>
          {section ? draw(section.blocks) : null}
        </div>
        {following ? (
          <button type="button" class={`${GHOST} ${B_NEXTPART}`} onClick={() => pick(picked + 1)}>
            {`Next part: ${following.label}`}
            <Icon of={ArrowRight} />
          </button>
        ) : null}
        {draw(next)}
      </div>
    </div>
  );
}
