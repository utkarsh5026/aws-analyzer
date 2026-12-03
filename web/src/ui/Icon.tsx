/**
 * A Lucide line drawing beside a button's or link's words (Run, Read again, Download, Close...), in the text's colour,
 * hidden from screen readers since the words say it. `alone` is for a button that is only its icon: it keeps no gap
 * after it, and the button carries the words as its `aria-label` or `title`.
 */

import type { LucideIcon } from "lucide-preact";

const ICON = [
  "aa-icon tw:[.aa-opentabs_summary_&]:m-0 tw:[.aa-ready_&]:m-0 tw:[.aa-ready_&]:text-accent",
  "tw:[.aa-ready.aa-bad_&]:text-bad tw:[.aa-tip-head_&]:text-accent tw:[.aa-tip-head_&]:flex-none",
  "tw:[.aa-tip-head_&]:m-0 tw:[.aa-tip_.aa-tip-reads_&]:flex-none tw:[.aa-tip_.aa-tip-reads_&]:mt-[3px]",
  "tw:[.aa-tip_.aa-tip-reads_&]:mx-0 tw:[.aa-tip_.aa-tip-reads_&]:mb-0",
  "tw:[.aa-tip_.aa-tip-hint_&]:flex-none tw:[.aa-tip_.aa-tip-hint_&]:mt-[3px]",
  "tw:[.aa-tip_.aa-tip-hint_&]:mx-0 tw:[.aa-tip_.aa-tip-hint_&]:mb-0 tw:[.aa-run-row_&]:text-muted",
  "tw:[.aa-run-row_&]:[transition:transform_.15s]",
  "tw:[.aa-run-row[aria-expanded='true']_&]:[transform:rotate(90deg)]",
  "tw:motion-reduce:[.aa-run-row_&:is(html_*)]:[transition:none] tw:[.aa-hero-pill_&]:text-ok",
  "tw:[.aa-searchbox_>_&]:flex-none tw:[.aa-searchbox_>_&]:text-muted tw:[.aa-picker_&]:text-muted",
  "tw:[.aa-s3-address-end_&]:opacity-0 tw:[.aa-s3-address-end_&]:[transition:opacity_.12s]",
  "tw:[.aa-s3-address:hover_.aa-s3-address-end_&]:opacity-100",
  "tw:[.aa-s3-address-end:focus-visible_&]:opacity-100 tw:[.aa-s3-drow_>_dd_>_.aa-copy_&]:m-0",
  "tw:[.aa-tp_.aa-tp-field_>_&:first-child]:text-accent",
  "tw:[.aa-tp_.aa-tp-field_>_&:is(html_*):last-child]:text-muted",
  "tw:[.aa-tp_.aa-tp-field_>_&:last-child]:[transition:transform_.12s]",
  "tw:[.aa-tp.aa-open_.aa-tp-field_>_&:last-child]:[transform:rotate(180deg)] tw:inline-block",
  "tw:flex-none tw:[vertical-align:-0.2em] tw:[margin-inline-end:.35em]",
  "tw:[.aa-s3-actions_a_&:last-child]:[margin-inline:.3em]",
  "tw:[.aa-b-nextpart_&:last-child]:[margin-inline:.3em] tw:[.aa-bk-up_&]:[margin-inline:.3em]",
  "tw:[.aa-bk-down_&]:[margin-inline:.3em]",
].join(" ");

const ICON_SIZE = 15;
const LINE_WIDTH = 2;

export function Icon({
  of: Drawing,
  alone = false,
  size = ICON_SIZE,
}: {
  of: LucideIcon;
  alone?: boolean;
  size?: number;
}) {
  const className = alone ? `${ICON} aa-icon-alone tw:[&]:[margin-inline-end:0]` : ICON;
  return <Drawing class={className} size={size} strokeWidth={LINE_WIDTH} aria-hidden="true" />;
}
