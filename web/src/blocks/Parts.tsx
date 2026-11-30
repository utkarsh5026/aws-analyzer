/**
 * A long report in parts: the list of its parts on the right, like a page's contents (the page's own sidebar is on
 * the left), each with its warnings counted; the part picked beside it, and under it the way to the next part and
 * the report's next steps, so nothing needs a long scroll. ↑ and ↓ move through the list. The reader can switch to
 * one long page instead, and the page remembers which.
 */

import { signal } from "@preact/signals";
import { ArrowRight } from "lucide-preact";
import type { ComponentChildren } from "preact";
import { useRef, useState } from "preact/hooks";
import type { Block } from "../api/types";
import { Icon } from "../ui/Icon";
import type { Section } from "./sections";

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
    <button type="button" class="aa-ghost aa-b-viewswitch" onClick={() => setReportViewMode(other)}>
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
  const list = useRef<HTMLDivElement>(null);
  const move = (event: KeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step === undefined) return;
    event.preventDefault();
    const index = (picked + step + sections.length) % sections.length;
    onPick(index);
    list.current?.querySelectorAll<HTMLButtonElement>("[role=tab]")[index]?.focus();
  };
  return (
    <div ref={list} class="aa-b-partlist" role="tablist" aria-orientation="vertical" onKeyDown={move}>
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
          <span class="aa-b-partname">{section.label}</span>
          {section.warnings ? <span class="aa-b-partwarn">{section.warnings}</span> : null}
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

/** The report's parts, one shown at a time beside the list of them, with its next steps under the part. */
export function Parts({ sections, next, draw }: PartsProps) {
  const [pickedKey, setPickedKey] = useState(sections[0]?.key ?? "");
  const found = sections.findIndex((section) => section.key === pickedKey);
  const picked = Math.max(found, 0);
  const section = sections[picked];
  const following = sections[picked + 1];
  const pick = (index: number) => setPickedKey(sections[index]?.key ?? "");
  return (
    <div class="aa-b-parts">
      <nav class="aa-b-partnav" aria-label="Parts of this report">
        <p class="aa-b-partcount">{`${sections.length} parts`}</p>
        <PartList sections={sections} picked={picked} onPick={pick} />
        <ViewSwitch mode="parts" />
      </nav>
      <div class="aa-b-part">
        <div role="tabpanel" aria-label={section?.label}>
          {section ? draw(section.blocks) : null}
        </div>
        {following ? (
          <button type="button" class="aa-ghost aa-b-nextpart" onClick={() => pick(picked + 1)}>
            {`Next part: ${following.label}`}
            <Icon of={ArrowRight} />
          </button>
        ) : null}
        {draw(next)}
      </div>
    </div>
  );
}
