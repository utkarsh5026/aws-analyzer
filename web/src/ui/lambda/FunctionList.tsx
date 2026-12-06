/**
 * Lambda's function list (#/lambda_functions/list?region=...): every function in the region, or every region,
 * read in three steps so the list shows at once and fills in (the functions, then CloudWatch's numbers, then who may
 * call each), each step's answer the whole list as far as it's read. A line each, kept short: its name and runtime,
 * its status in a word or two, calls, errors, run time and cost a month. The views (all, worth a look, healthy), the
 * search and a click on a column header filter and sort in the page, without asking again. A click shows the function
 * at a glance beside the list (‹ › and Esc), from the list alone; its Analyze button reads the function's page (its
 * settings, triggers and numbers) only when asked, and lists what to fix. Its name opens its page. When some functions
 * are on a runtime past or near end of support, a banner above the list says how many, when Lambda stops updating them
 * and which to move first, and its Show them picks the Old runtime view. Once the third step is read, a function AWS
 * Compute Optimizer suggests a smaller size for shows the saving under its cost ("AWS: −$31.20"), and the Can save view
 * keeps those.
 */

import {
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  History,
  RotateCw,
  ScanSearch,
  X,
} from "lucide-preact";
import type { ComponentChildren } from "preact";
import { useEffect, useMemo, useState } from "preact/hooks";
import { api } from "../../api/client";
import type { FunctionPage } from "../../api/function";
import type { ListedFunction, FunctionList as Listing, ListStep, RuntimeNotice } from "../../api/functions";
import type { Service } from "../../api/types";
import { Prose } from "../../blocks/actions";
import { readAgo } from "../../lib/ago";
import {
  analyzeAddress,
  CAN_SAVE_CHIP,
  chipCounts,
  EVERY_REGION,
  errorShare,
  FIRST_SORT,
  functionCounts,
  functionStatus,
  glanceFacts,
  isWorthALook,
  listAddress,
  listPage,
  monthlyMoney,
  nextSorting,
  nextStep,
  OLD_RUNTIME_CHIP,
  offeredChips,
  parseRemembered,
  READING_WORDS,
  REMEMBER_MOST_CHARS,
  rememberedKey,
  runTime,
  type SortColumn,
  type Sorting,
  savingLine,
  shortCount,
  shownFunctions,
  stepLines,
  tookWords,
} from "../../lib/functionList";
import { functionPage, pageForAction } from "../../lib/pages";
import { catalog } from "../../state";
import { Crumbs } from "../bits";
import { Icon } from "../Icon";
import { B_NOTE, GHOST, HEAD, QUIET, RISE, SEG, SHEEN, SHINE, SPIN, SR, STROKES } from "../look";
import { RegionPicker, RegionTag } from "../RegionPicker";
import { useArrival } from "../useArrival";
import { useEscape } from "../useEscape";
import { useRead } from "../useRead";

const FL_STEP_DOT = "aa-fl-step-dot tw:w-[7px] tw:h-[7px] tw:rounded-[50%] tw:[border:1.5px_solid_var(--line-2)]";
const FL_STEPS = [
  "aa-fl-steps tw:flex tw:flex-wrap tw:items-center tw:gap-1 tw:m-0 tw:p-0 tw:list-none",
  "tw:text-[.78rem]",
].join(" ");
const FL_STEP = [
  "aa-fl-step tw:inline-flex tw:items-center tw:gap-1.5 tw:py-1 tw:px-2.5 tw:border tw:border-line",
  "tw:rounded-full tw:bg-surface tw:text-muted tw:whitespace-nowrap",
  "tw:[.aa-fl-step_+_&::before]:[content:''] tw:[.aa-fl-step_+_&::before]:w-2.5",
  "tw:[.aa-fl-step_+_&::before]:h-[1px] tw:[.aa-fl-step_+_&::before]:-ml-[15px]",
  "tw:[.aa-fl-step_+_&::before]:mr-[1px] tw:[.aa-fl-step_+_&::before]:bg-line-2 tw:[&_svg]:w-[13px]",
  "tw:[&_svg]:h-[13px] tw:[:where(&).aa-fl-step-reading]:text-ink",
  "tw:[:where(&).aa-fl-step-reading]:[border-color:color-mix(in_srgb,var(--accent)_55%,var(--line))]",
  "tw:[:where(&).aa-fl-step-done]:text-ink tw:[:where(&).aa-fl-step-done_svg]:text-ok",
  "tw:[&.aa-fl-step-done_svg]:[animation:aa-pop_.35s_cubic-bezier(.2,1.6,.4,1)]",
  "tw:motion-reduce:[&.aa-fl-step-done_svg]:[animation:none]",
  "tw:[:where(&).aa-fl-step-failed]:text-bad",
  "tw:[:where(&).aa-fl-step-failed]:[border-color:color-mix(in_srgb,var(--bad)_50%,var(--line))]",
].join(" ");
const FL_LINE = [
  "aa-fl-line tw:m-0 tw:text-muted tw:text-[.88rem] tw:flex tw:flex-wrap tw:items-center",
  "tw:gap-[4px_8px] tw:[&_>_span_+_span::before]:[content:var(--char-b7)]",
  "tw:[&_>_span_+_span::before]:mr-2 tw:[&_>_span_+_span::before]:text-line-2 tw:[&.aa-bad]:text-bad",
].join(" ");
const FL_TABLE = [
  "aa-fl-table tw:border tw:border-line tw:rounded-[14px] tw:bg-surface tw:overflow-hidden",
  "tw:[box-shadow:0_1px_2px_rgba(43,38,34,.04),0_8px_24px_rgba(43,38,34,.04)]",
].join(" ");
const FL_HEAD = [
  "aa-fl-head tw:grid tw:items-center tw:gap-3.5 tw:px-4.5",
  "tw:grid-cols-[minmax(0,1fr)_9.5em_4.6em_4.4em_4.8em_5.4em]",
  "tw:[.aa-with-panel_&]:grid-cols-[minmax(0,1fr)_9.5em_4.6em_4.4em] tw:pt-2.5 tw:pb-2.5 tw:border-b",
  "tw:border-b-line tw:[@media(max-width:900px)]:grid-cols-[minmax(0,1fr)_auto_5.4em]",
  "tw:[@media(max-width:900px)]:[.aa-with-panel_&:is(html_*)]:grid-cols-[minmax(0,1fr)_auto_5.4em]",
].join(" ");
const FL_COL = [
  "aa-fl-col tw:[.aa-with-panel_:where(&).aa-fl-c-duration]:hidden",
  "tw:[.aa-with-panel_:where(&).aa-fl-c-cost]:hidden tw:border-0 tw:[background:none] tw:py-0.5 tw:px-0",
  "tw:text-[.78rem] tw:text-muted tw:text-right tw:cursor-pointer tw:whitespace-nowrap",
  "tw:hover:text-ink tw:[&.aa-on]:text-ink tw:[:where(&).aa-fl-c-name]:text-left",
  "tw:[:where(&).aa-fl-c-problems]:text-left",
  "tw:[@media(max-width:900px)]:[:where(&).aa-fl-c-calls]:hidden",
  "tw:[@media(max-width:900px)]:[:where(&).aa-fl-c-errors]:hidden",
  "tw:[@media(max-width:900px)]:[:where(&).aa-fl-c-duration]:hidden",
  "tw:[@media(max-width:900px)]:[.aa-with-panel_:where(&):is(html_*).aa-fl-c-cost]:block",
  "tw:[.aa-fl-skeleton_&]:cursor-default",
].join(" ");
const FL_ROWS = "aa-fl-rows tw:m-0 tw:p-0 tw:list-none";
const FL_ROW = [
  "aa-fl-row tw:grid tw:items-center tw:gap-3.5 tw:py-0 tw:px-4.5",
  "tw:grid-cols-[minmax(0,1fr)_9.5em_4.6em_4.4em_4.8em_5.4em]",
  "tw:[.aa-with-panel_&]:grid-cols-[minmax(0,1fr)_9.5em_4.6em_4.4em] tw:relative tw:min-h-15",
  "tw:text-[.9rem] tw:border-t tw:border-t-line tw:[transition:background_.12s] tw:first:border-t-0",
  "tw:hover:bg-paper tw:[&:is(html_*).aa-on]:bg-accent-soft",
  "tw:[&.aa-on]:[box-shadow:inset_3px_0_0_var(--accent)] tw:[&_>_:not(.aa-fl-open)]:pointer-events-none",
  "tw:[&_a]:[pointer-events:auto] tw:[&_a]:relative",
  "tw:[@media(max-width:900px)]:grid-cols-[minmax(0,1fr)_auto_5.4em]",
  "tw:[@media(max-width:900px)]:[.aa-with-panel_&:is(html_*)]:grid-cols-[minmax(0,1fr)_auto_5.4em]",
  "tw:[.aa-fl-skeleton_&]:[animation:aa-fade-in_.3s_ease_both]",
  "tw:[.aa-fl-skeleton_&]:[&]:[animation-delay:calc(var(--aa-row)_*_40ms)]",
  "tw:motion-reduce:[.aa-fl-skeleton_&]:[animation:none]",
].join(" ");
const FL_WHO = "aa-fl-who tw:min-w-0 tw:flex tw:flex-col tw:gap-[1px] tw:py-[9px] tw:px-0";
const SKEL = [
  "aa-skel tw:[.aa-with-panel_:where(&).aa-fl-c-duration]:hidden",
  "tw:[.aa-with-panel_:where(&).aa-fl-c-cost]:hidden tw:[:where(&).aa-fl-c-name]:text-left",
  "tw:[:where(&).aa-fl-c-problems]:text-left",
  "tw:[@media(max-width:900px)]:[:where(&).aa-fl-c-calls]:hidden",
  "tw:[@media(max-width:900px)]:[:where(&).aa-fl-c-errors]:hidden",
  "tw:[@media(max-width:900px)]:[:where(&).aa-fl-c-duration]:hidden",
  "tw:[@media(max-width:900px)]:[.aa-with-panel_:where(&).aa-fl-c-cost]:block tw:block tw:h-2.5",
  "tw:rounded-sm tw:[justify-self:end] tw:w-[70%]",
  "tw:[&.aa-fl-c-problems]:[justify-self:start] tw:[&.aa-fl-c-problems]:w-[6.5em]",
  "tw:[&.aa-fl-c-problems]:h-5 tw:[&.aa-fl-c-problems]:rounded-full",
  "tw:[.aa-fl-who_&]:[justify-self:start] tw:[.aa-fl-who_&]:h-[11px] tw:[.aa-fl-who_&]:my-0.5",
  "tw:[.aa-fl-who_&]:mx-0",
].join(" ");
const FL_SEARCH = [
  "aa-fl-search tw:flex tw:flex-wrap tw:items-center tw:gap-2.5 tw:[&_input]:[flex:1_1_320px]",
  "tw:[&_input]:min-w-0 tw:[&_input]:h-9.5 tw:[&_input]:py-0 tw:[&_input]:px-3 tw:[&_input]:border",
  "tw:[&_input]:border-line-2 tw:[&:is(html_*)_input]:rounded-[10px] tw:[&_input]:bg-surface",
  "tw:[&:is(html_*)_input]:text-ink",
].join(" ");
const FL_VIEWS = [
  "aa-fl-views tw:[&]:p-[3px] tw:[&]:border-0 tw:[&]:rounded-[10px] tw:[&]:bg-paper-2 tw:gap-0.5",
  "tw:[&_button]:inline-flex tw:[&_button]:items-center tw:[&_button]:gap-1.5",
  "tw:[&:is(html_*)_button]:py-[5px] tw:[&:is(html_*)_button]:px-3 tw:[&:is(html_*)_button]:rounded-lg",
  "tw:[&:is(html_*):is(html_*)_button]:text-[.85rem] tw:[&:is(html_*):is(html_*)_button]:text-muted",
  "tw:[&:is(html_*)_button.aa-on]:bg-surface tw:[&:is(html_*)_button.aa-on]:text-ink",
  "tw:[&_button.aa-on]:font-medium tw:[&_button.aa-on]:[box-shadow:0_1px_2px_rgba(43,38,34,.12)]",
].join(" ");
const FL_STATUS = [
  "aa-fl-status tw:inline-flex tw:items-center tw:gap-1.5 tw:pt-0.5 tw:pr-2.5 tw:pb-0.5 tw:pl-2",
  "tw:rounded-full tw:whitespace-nowrap tw:text-[.8rem] tw:font-medium tw:text-muted tw:bg-paper-2",
  "tw:[&.aa-tone-bad]:text-bad tw:[&.aa-tone-bad]:bg-bad-soft tw:[&.aa-tone-warn]:text-warn",
  "tw:[&.aa-tone-warn]:[background:color-mix(in_srgb,var(--warn)_12%,var(--surface))]",
  "tw:[&.aa-tone-ok]:text-ok",
  "tw:[&.aa-tone-ok]:[background:color-mix(in_srgb,var(--ok)_11%,var(--surface))]",
].join(" ");
const FL_STATUS_DOT = [
  "aa-fl-status-dot tw:flex-none tw:w-[7px] tw:h-[7px] tw:rounded-[50%] tw:bg-line-2",
  "tw:[.aa-tone-bad_>_&]:bg-bad tw:[&.aa-tone-bad]:bg-bad tw:[.aa-tone-warn_>_&]:bg-warn",
  "tw:[&.aa-tone-warn]:bg-warn tw:[.aa-tone-ok_>_&]:bg-ok tw:[&.aa-tone-ok]:bg-ok",
  "tw:[.aa-tone-idle_>_&]:[background:none] tw:[.aa-tone-idle_>_&]:[border:1.5px_solid_var(--muted)]",
  "tw:[&.aa-tone-idle]:[background:none] tw:[&.aa-tone-idle]:[border:1.5px_solid_var(--muted)]",
  "tw:[.aa-fl-fixes_li_&]:mt-[7px]",
].join(" ");
const FL_OPEN = "aa-fl-open tw:absolute tw:inset-0 tw:w-full tw:border-0 tw:[background:none] tw:cursor-pointer";
const FL_NAME = [
  "aa-fl-name tw:flex tw:items-baseline tw:gap-2 tw:min-w-0 tw:[&_a]:font-mono tw:[&_a]:font-semibold",
  "tw:[&_a]:text-ink tw:[&_a]:no-underline tw:[&_a]:overflow-hidden tw:[&_a]:text-ellipsis",
  "tw:[&_a]:whitespace-nowrap tw:[&_a]:[font-variant-ligatures:none] tw:[&_a:hover]:text-accent",
  "tw:[&_a:hover]:underline tw:[@media(max-width:900px)]:[&:is(html_*)_a]:whitespace-normal",
  "tw:[@media(max-width:900px)]:[&_a]:[overflow-wrap:anywhere]",
].join(" ");
const FL_RT = "aa-fl-rt tw:text-[.78rem] tw:text-muted tw:[&.aa-tone-warn]:text-warn tw:[&.aa-tone-bad]:text-bad";
const FL_NUM = [
  "aa-fl-num tw:[.aa-with-panel_:where(&).aa-fl-c-duration]:hidden",
  "tw:[.aa-with-panel_:where(&).aa-fl-c-cost]:hidden tw:[:where(&).aa-fl-c-name]:text-left",
  "tw:[:where(&).aa-fl-c-problems]:text-left tw:text-right tw:[font-variant-numeric:tabular-nums]",
  "tw:whitespace-nowrap tw:[&.aa-tone-bad]:text-bad tw:[&.aa-tone-bad]:font-semibold",
  "tw:[&.aa-tone-warn]:text-warn tw:[&.aa-tone-warn]:font-semibold",
  "tw:[@media(max-width:900px)]:[:where(&).aa-fl-c-calls]:hidden",
  "tw:[@media(max-width:900px)]:[:where(&).aa-fl-c-errors]:hidden",
  "tw:[@media(max-width:900px)]:[:where(&).aa-fl-c-duration]:hidden",
  "tw:[@media(max-width:900px)]:[.aa-with-panel_:where(&):is(html_*).aa-fl-c-cost]:block",
].join(" ");
const FL_ANALYZE = [
  "aa-fl-analyze tw:flex tw:flex-wrap tw:gap-2 tw:[&:is(html_*)_a]:inline-flex tw:[&_a]:items-center",
  "tw:[&_a]:py-0 tw:[&_a]:px-4 tw:[&_a]:no-underline",
].join(" ");
const FL_ANALYZE_GO = [
  "aa-fl-analyze-go tw:[.aa-fl_&]:[flex:1_1_160px] tw:[.aa-fl_&]:inline-flex tw:[.aa-fl_&]:items-center",
  "tw:[.aa-fl_&]:justify-center tw:[.aa-fl_&]:gap-2 tw:[.aa-fl_&]:h-10.5 tw:[.aa-fl_&]:border-0",
  "tw:[.aa-fl_&]:rounded-[11px] tw:[.aa-fl_&]:bg-ink tw:[.aa-fl_&]:text-page tw:[.aa-fl_&]:font-medium",
  "tw:[.aa-fl_&]:cursor-pointer tw:[.aa-fl_&]:[transition:transform_.1s,opacity_.15s]",
  "tw:[.aa-fl_&:hover]:opacity-88 tw:[.aa-fl_&:active]:[transform:translateY(1px)]",
].join(" ");
const FL_ANALYZING = "aa-fl-analyzing tw:flex tw:flex-col tw:gap-2.5 tw:text-[.88rem]";
const FL_BAR = `aa-fl-bar tw:relative tw:h-1 tw:rounded-xs tw:bg-paper-2 tw:overflow-hidden ${STROKES}`;
const FL_FIXES = [
  "aa-fl-fixes tw:flex tw:flex-col tw:gap-1 tw:[animation:aa-fade-in_.2s_ease_both] tw:[&_h3]:m-0",
  "tw:[&_h3]:text-[.95rem] tw:[&_h3]:font-semibold tw:[&_ul]:my-0 tw:[&_ul]:-mx-2.5 tw:[&_ul]:p-0",
  "tw:[&_ul]:list-none tw:[&_li_a]:flex tw:[&_li_a]:items-start tw:[&_li_a]:gap-2.5",
  "tw:[&_li_a]:py-[9px] tw:[&_li_a]:px-2.5 tw:[&_li_a]:rounded-[9px] tw:[&_li_a]:text-ink",
  "tw:[&_li_a]:no-underline tw:[&_li_a]:text-[.88rem] tw:[&_li_a]:leading-[1.45]",
  "tw:[&_li_a:hover]:bg-paper tw:[&_li_svg]:flex-none tw:[&_li_svg]:mt-[3px] tw:[&_li_svg]:text-muted",
  "tw:motion-reduce:[animation:none]",
].join(" ");
const LINK_BUTTON = [
  "aa-link-button tw:[.aa-fl_&]:border-0 tw:[.aa-fl_&]:[background:none] tw:[.aa-fl_&]:p-0",
  "tw:[.aa-fl_&]:text-muted tw:[.aa-fl_&]:text-[.8rem] tw:[.aa-fl_&]:cursor-pointer",
  "tw:[.aa-fl_&:hover]:text-ink tw:[.aa-fl_&:hover]:underline",
].join(" ");
const FL_CLEAR = [
  "aa-fl-clear tw:flex tw:items-center tw:gap-2 tw:m-0 tw:p-3 tw:rounded-[10px] tw:text-ok",
  "tw:[background:color-mix(in_srgb,var(--ok)_10%,var(--surface))] tw:text-[.88rem]",
].join(" ");
const FL_DEEPER = [
  "aa-fl-deeper tw:inline-flex tw:items-center tw:gap-1.5 tw:mt-2 tw:font-medium tw:no-underline",
  "tw:hover:underline",
].join(" ");
const FL_PANEL = [
  "aa-fl-panel tw:sticky tw:top-3 tw:flex tw:flex-col tw:gap-4 tw:pt-4 tw:px-5.5 tw:pb-5.5 tw:border",
  "tw:border-line tw:rounded-[14px] tw:bg-surface",
  "tw:[box-shadow:0_1px_2px_rgba(43,38,34,.04),0_8px_24px_rgba(43,38,34,.05)]",
  "tw:[animation:aa-fade-in_.15s_ease_both] tw:[&_h2]:m-0 tw:[&_h2]:[font-style:normal]",
  "tw:[&_h2]:[font-variant-numeric:normal] tw:[&_h2]:[font-variant-caps:normal]",
  "tw:[&_h2]:[font-variant-east-asian:normal] tw:[&_h2]:[font-variant-alternates:normal]",
  "tw:[&_h2]:[font-variant-position:normal] tw:[&_h2]:font-semibold tw:[&_h2]:text-[1.15rem]",
  "tw:[&_h2]:leading-[normal] tw:[&_h2]:font-mono tw:[&_h2]:[font-variant-ligatures:none]",
  "tw:[&_h2]:[overflow-wrap:anywhere] tw:[&_h2_a]:text-ink tw:[&_h2_a]:no-underline",
  "tw:[&_h2_a:hover]:text-accent tw:[&_h2_a:hover]:underline tw:[@media(max-width:900px)]:static",
  "tw:motion-reduce:[animation:none]",
].join(" ");
const FL_FACTS = [
  "aa-fl-facts tw:grid tw:grid-cols-[repeat(3,minmax(0,1fr))] tw:gap-[14px_12px] tw:m-0 tw:py-4 tw:px-0",
  "tw:border-t tw:border-t-line tw:border-b tw:border-b-line tw:[&_dt]:text-muted",
  "tw:[&_dt]:text-[.78rem] tw:[&_dd]:mt-0.5 tw:[&_dd]:mx-0 tw:[&_dd]:mb-0 tw:[&_dd]:font-semibold",
  "tw:[&_dd]:[font-variant-numeric:tabular-nums]",
  "tw:[@media(max-width:900px)]:grid-cols-[repeat(2,minmax(0,1fr))]",
].join(" ");
const FL_BODY = [
  "aa-fl-body tw:grid tw:grid-cols-[minmax(0,1fr)] tw:gap-5 tw:[align-items:start]",
  "tw:[&.aa-with-panel]:grid-cols-[minmax(0,3fr)_minmax(320px,2fr)]",
  "tw:[@media(max-width:900px)]:[&:is(html_*).aa-with-panel]:grid-cols-[minmax(0,1fr)]",
].join(" ");
const FL = [
  "aa-fl tw:flex tw:flex-col tw:gap-4",
  "tw:[&_:is(a,button,select,input):focus-visible]:[outline:2px_solid_var(--focus)]",
  "tw:[&_:is(a,button,select,input):focus-visible]:[outline-offset:2px]",
  "tw:[&:is(html_*)_:is(a,button,select,input):focus-visible]:rounded-md",
  "tw:[&:is(html_*)_button]:[font:inherit] tw:[&:is(html_*)_button]:text-inherit",
  "tw:[&_select]:[font:inherit] tw:[&_select]:text-inherit tw:[&_input]:[font:inherit]",
  "tw:[&_input]:text-inherit",
].join(" ");
const FL_TOP = [
  "aa-fl-top tw:flex tw:flex-wrap tw:items-end tw:justify-between tw:gap-[12px_24px]",
  "tw:[&:is(html_*)_h1]:mb-0.5",
].join(" ");
const FL_AGAIN = [
  "aa-fl-again tw:[&_svg]:[transition:transform_.2s]",
  "tw:[&.aa-on_svg]:[animation:spin_1s_linear_infinite] tw:disabled:opacity-75",
  "tw:disabled:cursor-default tw:motion-reduce:[&.aa-on_svg]:[animation:none]",
].join(" ");
const FL_EMPTY = [
  "aa-fl-empty tw:m-0 tw:p-5.5 tw:text-muted tw:border tw:border-dashed tw:border-line-2",
  "tw:rounded-[14px]",
].join(" ");

const kept = new Map<string, Listing>();
const COLUMNS: { column: SortColumn; label: string; title: string }[] = [
  { column: "name", label: "Function", title: "Sort by name" },
  { column: "problems", label: "Status", title: "Problems first: failing, then warned, then the most failed calls" },
  { column: "calls", label: "Calls", title: "Sort by calls" },
  { column: "errors", label: "Errors", title: "Sort by the share of calls that failed" },
  { column: "duration", label: "Avg run", title: "Sort by the average run time" },
  { column: "cost", label: "$ / month", title: "Sort by the estimated monthly cost" },
];

interface Reading {
  listing: Listing | null;
  /** The step being read, or null once every step is (or one failed). */
  step: ListStep | null;
  error: string;
  /** Whether `listing` is the one kept from an earlier visit, shown while the region is read again. */
  isRemembered: boolean;
  /** How long each step read so far took, in ms, and when the one being read started. */
  took: Partial<Record<ListStep, number>>;
  startedAt: number;
}

function messageOf(problem: unknown): string {
  return problem instanceof Error ? problem.message : String(problem);
}

/** The region's list from an earlier visit, kept in this browser; null when there's none (or storage is off). */
function remembered(region: string): Listing | null {
  try {
    return parseRemembered(localStorage.getItem(rememberedKey(region)));
  } catch {
    return null;
  }
}

/** Keeps a list read whole for the next visit, unless it's too big to keep or storage is off. */
function remember(region: string, listing: Listing): void {
  try {
    const text = JSON.stringify(listing);
    if (text.length <= REMEMBER_MOST_CHARS) localStorage.setItem(rememberedKey(region), text);
  } catch {
    // A full or blocked storage only means the next visit reads from the start.
  }
}

/**
 * The region's list, read step by step: each answer replaces the one before, and is kept for the session. A region
 * this session hasn't read yet starts from the list kept from the last visit, if there's one, shown until the first
 * step comes back.
 */
function useFunctionList(region: string, refreshed: number): Reading {
  const [reading, setReading] = useState<Reading>(() => ({
    listing: kept.get(region) ?? remembered(region),
    step: "list",
    error: "",
    isRemembered: !kept.has(region),
    took: {},
    startedAt: Date.now(),
  }));

  useEffect(() => {
    let isCurrent = true;
    const refresh = refreshed > 0;
    const read = async () => {
      const inSession = refresh ? null : (kept.get(region) ?? null);
      let listing = inSession ?? remembered(region);
      let isRemembered = !inSession && listing !== null;
      let step: ListStep | null = inSession ? nextStep(inSession) : "list";
      const took: Partial<Record<ListStep, number>> = {};
      let startedAt = Date.now();
      setReading({ listing, step, error: "", isRemembered, took: { ...took }, startedAt });
      while (step && isCurrent) {
        try {
          listing = await api<Listing>(listAddress(region, step, refresh && step === "list"));
        } catch (problem) {
          if (isCurrent) setReading({ listing, step, error: messageOf(problem), isRemembered, took, startedAt });
          return;
        }
        if (!isCurrent) return;
        took[step] = Date.now() - startedAt;
        startedAt = Date.now();
        isRemembered = false;
        kept.set(region, listing);
        step = nextStep(listing);
        if (!step) remember(region, listing);
        setReading({ listing, step, error: "", isRemembered, took: { ...took }, startedAt });
      }
    };
    read();
    return () => {
      isCurrent = false;
    };
  }, [region, refreshed]);

  return reading;
}

const TICK_MS = 200;

/** Milliseconds since `since`, counted up while the component shows. */
function useSeconds(since: number): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(timer);
  }, [since]);
  return Math.max(0, now - since);
}

function RegionPick({ region, listing }: { region: string; listing: Listing | null }) {
  const choices = listing?.region_choices ?? [];
  const yours = choices[0] ?? catalog.value?.region ?? "";
  const counts = functionCounts(kept.values());
  return (
    <RegionPicker
      label="Region"
      id="aa-fl-region"
      value={region}
      yours={yours}
      choices={choices.length ? choices : undefined}
      allowAll
      counts={counts}
      countWord="function"
      onPick={(picked) => {
        location.hash = listPage(picked);
      }}
    />
  );
}

function count(value: number, word: string): string {
  return `${value.toLocaleString("en-US")} ${word}${value === 1 ? "" : "s"}`;
}

/** What reading CloudWatch cost: 'about $0.04', 'under $0.01'. */
function readCost(dollars: number): string {
  const money = monthlyMoney(dollars);
  return money.startsWith("<") ? `under ${money.slice(1)}` : `about ${money}`;
}

function StepMark({ state }: { state: string }) {
  if (state === "done") return <Icon of={Check} />;
  if (state === "failed") return <Icon of={CircleAlert} />;
  if (state === "reading") return <span class={SPIN} aria-hidden="true" />;
  return <span class={FL_STEP_DOT} aria-hidden="true" />;
}

/** The three steps the list is read in, each read, being read (with its seconds) or still to come. */
function Steps({ reading }: { reading: Reading }) {
  const { listing, step, error, took, startedAt } = reading;
  const done = reading.isRemembered ? [] : (listing?.steps ?? []);
  const elapsed = useSeconds(startedAt);
  return (
    <ol class={FL_STEPS} aria-label="Reading the list">
      {stepLines(done, step, Boolean(error)).map((line) => {
        const spent = took[line.step];
        let time = "";
        if (spent !== undefined) time = tookWords(spent);
        else if (line.state === "reading") time = tookWords(elapsed);
        return (
          <li key={line.step} class={`${FL_STEP} aa-fl-step-${line.state}`} title={READING_WORDS[line.step]}>
            <StepMark state={line.state} />
            <span class={line.state === "reading" ? SHINE : undefined}>{line.label}</span>
            {time ? (
              <span class="aa-fl-step-time tw:text-muted tw:[font-variant-numeric:tabular-nums] tw:text-[.72rem]">
                {time}
              </span>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}

function StatusLine({ reading }: { reading: Reading }) {
  const { listing, step, error, isRemembered } = reading;
  if (error) {
    return (
      <p class={`${FL_LINE} aa-bad`} role="alert">
        {`Couldn't read ${step === "list" || !listing ? "the functions" : "all of it"}: ${error}`}
      </p>
    );
  }
  if (step) {
    const shown = listing ? count(listing.functions.length, "function") : "";
    const since = isRemembered && listing ? `showing the list read ${readAgo(listing.read_at)} until it's in` : "";
    return (
      <div class="aa-fl-progress tw:flex tw:flex-wrap tw:items-center tw:gap-[6px_14px]" role="status">
        <Steps reading={reading} />
        <span class={FL_LINE}>{[shown, since].filter(Boolean).join(" · ")}</span>
      </div>
    );
  }
  if (!listing) return null;
  const worth = listing.functions.filter(isWorthALook).length;
  const cost = listing.metrics_read
    ? `${listing.metrics_read.toLocaleString("en-US")} CloudWatch metrics read (${readCost(listing.read_cost)})`
    : "";
  return (
    <p class={FL_LINE} title={cost}>
      <span>{count(listing.functions.length, "function")}</span>
      {worth ? (
        <span class="aa-fl-worth tw:text-bad tw:font-medium">{`${worth} worth a look`}</span>
      ) : (
        <span>all healthy</span>
      )}
      <span>{`read ${readAgo(listing.read_at)}`}</span>
    </p>
  );
}

const SKELETON_ROWS = 8;

/** Rows drawn while the first list is read, the shape of the table to come. */
function SkeletonTable() {
  return (
    <div class={`${FL_TABLE} aa-fl-skeleton`} aria-hidden="true">
      <div class={FL_HEAD}>
        {COLUMNS.map(({ column, label }) => (
          <span key={column} class={`${FL_COL} aa-fl-c-${column}`}>
            {label}
          </span>
        ))}
      </div>
      <ul class={FL_ROWS}>
        {Array.from({ length: SKELETON_ROWS }, (_, row) => (
          <li key={row} class={FL_ROW} style={{ "--aa-row": row }}>
            <span class={FL_WHO}>
              <span class={`${SKEL} ${SHEEN}`} style={{ width: `${40 + ((row * 17) % 35)}%` }} />
              <span
                class={`${SKEL} ${SHEEN} aa-skel-thin tw:[.aa-fl-who_&:is(html_*)]:h-2 tw:[.aa-fl-who_&]:opacity-70`}
                style={{ width: `${25 + ((row * 23) % 20)}%` }}
              />
            </span>
            <span class={`${SKEL} ${SHEEN} aa-fl-c-problems`} />
            <span class={`${SKEL} ${SHEEN} aa-fl-c-calls`} />
            <span class={`${SKEL} ${SHEEN} aa-fl-c-errors`} />
            <span class={`${SKEL} ${SHEEN} aa-fl-c-duration`} />
            <span class={`${SKEL} ${SHEEN} aa-fl-c-cost`} />
          </li>
        ))}
      </ul>
    </div>
  );
}

function Notes({ listing }: { listing: Listing }) {
  if (!listing.notes.length) return null;
  return (
    <ul class="aa-fl-notes tw:m-0 tw:p-0 tw:list-none tw:flex tw:flex-col tw:gap-1.5">
      {listing.notes.map((note) => (
        <li key={note.message} class={`${B_NOTE} aa-b-${note.level}`}>
          <Prose parts={note.parts} />
        </li>
      ))}
    </ul>
  );
}

const FL_SAVING = "aa-fl-saving tw:block tw:text-[.74rem] tw:font-medium tw:text-ok tw:whitespace-nowrap";

const FL_RUNTIMES = [
  "aa-fl-runtimes tw:flex tw:flex-wrap tw:items-center tw:gap-[10px_18px] tw:m-0 tw:py-3 tw:px-4",
  "tw:border tw:border-warn-ring tw:bg-warn-soft tw:rounded-[12px]",
  "tw:[&.aa-tone-bad]:border-bad tw:[&.aa-tone-bad]:bg-bad-soft",
].join(" ");
const FL_RUNTIMES_WORDS = "aa-fl-runtimes-words tw:flex-1 tw:min-w-[260px] tw:m-0 tw:text-[.88rem] tw:leading-normal";
const FL_RUNTIMES_ICON = ["aa-fl-runtimes-icon tw:shrink-0 tw:text-warn tw:[.aa-tone-bad_&]:text-bad"].join(" ");

interface RuntimesProps {
  notice: RuntimeNotice;
  isShowing: boolean;
  onShow: () => void;
}

function RuntimeBanner({ notice, isShowing, onShow }: RuntimesProps) {
  return (
    <section class={`${FL_RUNTIMES} aa-tone-${notice.tone}`} aria-label="Runtimes">
      <span class={FL_RUNTIMES_ICON}>
        <Icon of={History} />
      </span>
      <p class={FL_RUNTIMES_WORDS}>
        <b>{notice.headline}.</b> <span class="tw:text-muted">{notice.detail}</span>
      </p>
      {isShowing ? null : (
        <button type="button" class={GHOST} onClick={onShow}>
          Show them
        </button>
      )}
    </section>
  );
}

interface ViewsProps {
  functions: ListedFunction[];
  chip: string;
  text: string;
  onChip: (key: string) => void;
  onText: (text: string) => void;
}

function SearchAndViews({ functions, chip, text, onChip, onText }: ViewsProps) {
  const counts = chipCounts(functions);
  const offered = offeredChips(counts, chip);
  return (
    <div class={FL_SEARCH}>
      <label class={SR} for="aa-fl-find">
        Search the functions
      </label>
      <input
        id="aa-fl-find"
        type="search"
        value={text}
        spellcheck={false}
        placeholder="Find a function: name, runtime, trigger…"
        onInput={(event) => onText(event.currentTarget.value)}
      />
      <fieldset class={`${SEG} ${FL_VIEWS}`} aria-label="Show">
        {offered.map((each) => (
          <button
            key={each.key}
            type="button"
            class={each.key === chip ? "aa-on" : ""}
            aria-pressed={each.key === chip}
            onClick={() => onChip(each.key)}
          >
            {each.label}
            <span class="aa-fl-view-count tw:text-[.75rem] tw:text-muted tw:[font-variant-numeric:tabular-nums]">
              {counts[each.key] ?? 0}
            </span>
          </button>
        ))}
      </fieldset>
    </div>
  );
}

interface HeaderProps {
  sorting: Sorting;
  onSort: (column: SortColumn) => void;
}

function Header({ sorting, onSort }: HeaderProps) {
  return (
    <div class={FL_HEAD}>
      {COLUMNS.map(({ column, label, title }) => {
        const isSorted = sorting.column === column;
        const arrow = isSorted ? (sorting.descending ? " ↓" : " ↑") : "";
        return (
          <button
            key={column}
            type="button"
            class={`${FL_COL} aa-fl-c-${column}${isSorted ? " aa-on" : ""}`}
            aria-pressed={isSorted}
            title={title}
            onClick={() => onSort(column)}
          >
            {isSorted ? `${arrow.trim()} ${label}` : label}
          </button>
        );
      })}
    </div>
  );
}

/** What a function's page is named by: its name, or its ARN when the list holds every region (a page reads one). */
function pageName(fn: ListedFunction, isMulti: boolean): string {
  return isMulti ? fn.arn : fn.name;
}

function errorTone(fn: ListedFunction): string {
  if (fn.error_level === "warn") return "bad";
  return fn.error_level ? "warn" : "";
}

/** A function's status as a pill: a dot and a word or two, coloured by how bad it is. */
function StatusPill({ fn }: { fn: ListedFunction }) {
  const status = functionStatus(fn);
  return (
    <span class={`${FL_STATUS} aa-tone-${status.tone || "unread"}`}>
      <span class={FL_STATUS_DOT} aria-hidden="true" />
      {status.label}
    </span>
  );
}

interface RowProps {
  fn: ListedFunction;
  isMulti: boolean;
  isOpen: boolean;
  /** Where it rises from among the rows taking the skeleton's place, or null when it's simply there. */
  arrivingAt: number | null;
  onOpen: () => void;
}

function Row({ fn, isMulti, isOpen, arrivingAt, onOpen }: RowProps) {
  const share = errorShare(fn);
  const tone = errorTone(fn);
  return (
    <li
      class={`${FL_ROW}${isOpen ? " aa-on" : ""}${arrivingAt === null ? "" : ` ${RISE}`}`}
      style={arrivingAt === null ? undefined : { "--aa-row": arrivingAt }}
    >
      <button
        type="button"
        class={FL_OPEN}
        aria-expanded={isOpen}
        aria-label={`${fn.name}: ${functionStatus(fn).label}`}
        onClick={onOpen}
      />
      <span class={FL_WHO}>
        <span class={FL_NAME}>
          <a href={functionPage(pageName(fn, isMulti))}>{fn.name}</a>
          {isMulti ? <RegionTag code={fn.region} codeOnly /> : null}
        </span>
        <span class={`${FL_RT} aa-tone-${fn.runtime_tone}`}>{fn.runtime_label}</span>
      </span>
      <span class="aa-fl-c-problems">
        <StatusPill fn={fn} />
      </span>
      {fn.calls === null ? (
        <>
          <span class={`${SKEL} ${SHEEN} aa-fl-c-calls`} />
          <span class={`${SKEL} ${SHEEN} aa-fl-c-errors`} />
          <span class={`${SKEL} ${SHEEN} aa-fl-c-duration`} />
          <span class={`${SKEL} ${SHEEN} aa-fl-c-cost`} />
        </>
      ) : (
        <>
          <span class={`${FL_NUM} aa-fl-c-calls`}>{shortCount(fn.calls)}</span>
          <span class={`${FL_NUM} aa-fl-c-errors${tone ? ` aa-tone-${tone}` : ""}`}>{share}</span>
          <span class={`${FL_NUM} aa-fl-c-duration`}>{runTime(fn.avg_ms)}</span>
          <span class={`${FL_NUM} aa-fl-c-cost`}>
            {monthlyMoney(fn.monthly_cost)}
            {savingLine(fn) ? (
              <small class={FL_SAVING} title={fn.suggestion?.headline}>
                {savingLine(fn)}
              </small>
            ) : null}
          </span>
        </>
      )}
    </li>
  );
}

function findingTone(level: string): string {
  if (level === "bad") return "bad";
  return level === "warn" ? "warn" : "idle";
}

/** Where a finding's link goes: the tab its first call names, else the function's page. */
function findingTarget(name: string, finding: FunctionPage["findings"][number]): string {
  for (const action of finding.actions) {
    const target = pageForAction(name, action);
    if (target) return target;
  }
  return functionPage(name);
}

/**
 * Analyze: nothing is read until it's pressed. Then the function's page (its settings, triggers, log group and
 * CloudWatch's days), and what's worth fixing, a line each, linking to the tab that shows it. Kept for the session,
 * so the same function analyzed again shows at once.
 */
function Analysis({ name }: { name: string }) {
  const [isAsked, setAsked] = useState(false);
  const read = useRead<FunctionPage>(isAsked ? analyzeAddress(name) : null);
  if (!isAsked) {
    return (
      <div class={FL_ANALYZE}>
        <button type="button" class={FL_ANALYZE_GO} onClick={() => setAsked(true)}>
          <Icon of={ScanSearch} />
          Analyze
        </button>
        <a class={GHOST} href={functionPage(name, "logs")}>
          Logs
        </a>
        <a class={GHOST} href={functionPage(name, "code")}>
          Code
        </a>
        <p class="aa-fl-hint tw:[flex-basis:100%] tw:mt-0.5 tw:mx-0 tw:mb-0 tw:text-muted tw:text-[.8rem]">
          Reads its settings, triggers and 30 days of numbers, then says what's worth fixing.
        </p>
      </div>
    );
  }
  if (read.reading || (!read.data && !read.error)) {
    return (
      <div class={FL_ANALYZING} role="status">
        <span class={FL_BAR} aria-hidden="true" />
        <span>Reading its settings, triggers and numbers…</span>
      </div>
    );
  }
  if (read.error || !read.data) {
    return (
      <div class={FL_ANALYZING}>
        <p class={`${FL_LINE} aa-bad`} role="alert">{`Couldn't analyze it: ${read.error}`}</p>
        <button type="button" class={GHOST} onClick={read.readAgain}>
          Try again
        </button>
      </div>
    );
  }
  const findings = read.data.findings;
  return (
    <section class={FL_FIXES} aria-label="What to fix">
      <div class="aa-fl-fixes-head tw:flex tw:items-baseline tw:justify-between tw:gap-2.5 tw:mb-1">
        <h3>{findings.length ? `${count(findings.length, "thing")} worth fixing` : "Nothing to fix"}</h3>
        <button type="button" class={LINK_BUTTON} onClick={read.readAgain}>
          Check again
        </button>
      </div>
      {findings.length ? (
        <ul>
          {findings.map((finding) => (
            <li key={finding.message}>
              <a href={findingTarget(name, finding)}>
                <span class={`${FL_STATUS_DOT} aa-tone-${findingTone(finding.level)}`} aria-hidden="true" />
                <span class="aa-fl-fix-text tw:flex-1 tw:min-w-0">
                  <Prose parts={finding.headline} />
                </span>
                <Icon of={ChevronRight} />
              </a>
            </li>
          ))}
        </ul>
      ) : (
        <p class={FL_CLEAR}>
          <Icon of={Check} />
          Its settings and numbers show nothing worth fixing.
        </p>
      )}
      <a class={FL_DEEPER} href={functionPage(name)}>
        See the full analysis
        <Icon of={ArrowRight} />
      </a>
    </section>
  );
}

interface PanelProps {
  fn: ListedFunction;
  isMulti: boolean;
  days: number;
  hasCallers: boolean;
  place: number;
  total: number;
  onStep: (step: number) => void;
  onClose: () => void;
}

function FunctionPanel({ fn, isMulti, days, hasCallers, place, total, onStep, onClose }: PanelProps) {
  useEscape(onClose);
  const name = pageName(fn, isMulti);
  const summary = fn.headline || fn.description;
  let callers: ComponentChildren = <span class={QUIET}>Reading…</span>;
  if (hasCallers && fn.triggers.length) {
    callers = fn.triggers.map((trigger) => (
      <span key={trigger} class="aa-fl-caller tw:py-0.5 tw:px-[9px] tw:rounded-[7px] tw:bg-paper-2">
        {trigger}
      </span>
    ));
  } else if (hasCallers) {
    callers = <span class={QUIET}>Nothing found: it's called directly</span>;
  }
  return (
    <aside class={FL_PANEL} aria-label={`${fn.name} at a glance`}>
      <div class="aa-fl-panel-bar tw:flex tw:items-center tw:gap-1.5 tw:mt-0 tw:-mx-2 tw:-mb-1.5">
        <button
          type="button"
          class={GHOST}
          disabled={place <= 0}
          onClick={() => onStep(-1)}
          title="The one above"
          aria-label="The one above"
        >
          <Icon of={ChevronLeft} alone />
        </button>
        <span class={QUIET}>{`${place + 1} of ${total}`}</span>
        <button
          type="button"
          class={GHOST}
          disabled={place >= total - 1}
          onClick={() => onStep(1)}
          title="The one below"
          aria-label="The one below"
        >
          <Icon of={ChevronRight} alone />
        </button>
        <span class="aa-s3-gap tw:flex-1 tw:[.aa-s3-search_&]:hidden" />
        <button type="button" class={GHOST} onClick={onClose} title="Close (Esc)" aria-label="Close">
          <Icon of={X} alone />
        </button>
      </div>
      <div class="aa-fl-panel-title tw:flex tw:flex-wrap tw:items-center tw:gap-[8px_12px]">
        <h2>
          <a href={functionPage(name)}>{fn.name}</a>
        </h2>
        <StatusPill fn={fn} />
      </div>
      <p class="aa-fl-summary tw:-mt-1.5 tw:mx-0 tw:mb-0 tw:text-muted tw:leading-[1.55]">
        {summary || `${fn.runtime_label} · ${fn.architecture}${isMulti ? ` · ${fn.region}` : ""}`}
      </p>
      <dl class={FL_FACTS}>
        {glanceFacts(fn, days).map((fact) => (
          <div key={fact.label}>
            <dt>{fact.label}</dt>
            <dd>{fact.value}</dd>
          </div>
        ))}
      </dl>
      <p class="aa-fl-callers tw:flex tw:flex-wrap tw:items-center tw:gap-1.5 tw:m-0 tw:text-[.85rem]">
        <span class="aa-fl-callers-label tw:text-muted tw:mr-1">Called by</span>
        {callers}
      </p>
      <Analysis key={fn.arn} name={name} />
    </aside>
  );
}

function emptyWords(listing: Listing, text: string, chip: string): string {
  if (!listing.functions.length) {
    const where = listing.region === EVERY_REGION ? "any region" : (listing.regions[0] ?? "this region");
    return `No Lambda functions in ${where}.`;
  }
  if (text) return `No function matches '${text}'${chip === "all" ? "" : " in this view"}.`;
  if (chip === OLD_RUNTIME_CHIP) return "No function is on a runtime past or near end of support.";
  if (chip === CAN_SAVE_CHIP) return "AWS suggests no smaller size for any of them.";
  return chip === "healthy" ? "None of them is healthy yet." : "Nothing is worth a look: every function is healthy.";
}

export function FunctionList({ service, args }: { service: Service; args: Record<string, string> }) {
  const region = args.region ?? "";
  const [refreshed, setRefreshed] = useState(0);
  const reading = useFunctionList(region, refreshed);
  const [text, setText] = useState("");
  const [chip, setChip] = useState("all");
  const [sorting, setSorting] = useState<Sorting>(FIRST_SORT);
  const [picked, setPicked] = useState("");
  const listing = reading.listing;
  const isArriving = useArrival(Boolean(listing));
  const functions = listing?.functions ?? [];
  const shown = useMemo(() => shownFunctions(functions, { chip, text, sorting }), [functions, chip, text, sorting]);
  const place = shown.findIndex((fn) => fn.arn === picked);
  const open = shown[place];
  const isMulti = region === EVERY_REGION;
  const isReading = Boolean(reading.step) && !reading.error;
  const isStale = reading.isRemembered && isReading;
  const bodyClass = `${FL_BODY}${open ? " aa-with-panel" : ""}${isStale ? " aa-fl-stale tw:opacity-72 tw:[transition:opacity_.2s]" : ""}`;

  useEffect(() => setPicked(""), [region]);

  return (
    <div class={FL}>
      <div class={FL_TOP}>
        <div class={HEAD}>
          <Crumbs service={service} group="Functions" />
          <h1>Functions</h1>
          <StatusLine reading={reading} />
        </div>
        <div class="aa-fl-controls tw:flex tw:flex-wrap tw:items-center tw:gap-2">
          <RegionPick region={region} listing={listing} />
          <button
            type="button"
            class={`${GHOST} ${FL_AGAIN}${isReading ? " aa-on" : ""}`}
            disabled={isReading}
            onClick={() => setRefreshed(refreshed + 1)}
          >
            <Icon of={RotateCw} />
            {isReading ? "Reading" : "Read again"}
          </button>
        </div>
      </div>
      {!listing && isReading ? <SkeletonTable /> : null}
      {listing ? (
        <>
          <Notes listing={listing} />
          {listing.runtimes ? (
            <RuntimeBanner
              notice={listing.runtimes}
              isShowing={chip === OLD_RUNTIME_CHIP}
              onShow={() => setChip(OLD_RUNTIME_CHIP)}
            />
          ) : null}
          {listing.functions.length ? (
            <SearchAndViews functions={functions} chip={chip} text={text} onChip={setChip} onText={setText} />
          ) : null}
          <div class={bodyClass}>
            {shown.length ? (
              <div class={FL_TABLE}>
                <Header sorting={sorting} onSort={(column) => setSorting(nextSorting(sorting, column))} />
                <ul class={FL_ROWS} aria-label="Functions">
                  {shown.map((fn, position) => (
                    <Row
                      key={fn.arn}
                      fn={fn}
                      isMulti={isMulti}
                      isOpen={fn.arn === picked}
                      arrivingAt={isArriving ? position : null}
                      onOpen={() => setPicked(fn.arn === picked ? "" : fn.arn)}
                    />
                  ))}
                </ul>
              </div>
            ) : (
              <p class={FL_EMPTY}>{emptyWords(listing, text, chip)}</p>
            )}
            {open ? (
              <FunctionPanel
                fn={open}
                isMulti={isMulti}
                days={listing.days}
                hasCallers={listing.steps.includes("extras")}
                place={place}
                total={shown.length}
                onStep={(step) => setPicked(shown[place + step]?.arn ?? picked)}
                onClose={() => setPicked("")}
              />
            ) : null}
          </div>
        </>
      ) : null}
    </div>
  );
}
