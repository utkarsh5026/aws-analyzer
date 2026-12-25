/**
 * The look the service lists share (Lambda's function list, Step Functions' state machine list): the step tracker,
 * the table, its rows and columns, the search and views, the status pill, the side panel and Analyze. A column's class
 * is `aa-fl-c-<key>`; calls, errors, duration and cost hide on a narrow screen or beside the panel, the way the
 * function list first drew them.
 */

import { STROKES } from "./look";

export const FL_STEP_DOT =
  "aa-fl-step-dot tw:w-[7px] tw:h-[7px] tw:rounded-[50%] tw:[border:1.5px_solid_var(--line-2)]";
export const FL_STEPS = [
  "aa-fl-steps tw:flex tw:flex-wrap tw:items-center tw:gap-1 tw:m-0 tw:p-0 tw:list-none",
  "tw:text-[.78rem]",
].join(" ");
export const FL_STEP = [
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
export const FL_LINE = [
  "aa-fl-line tw:m-0 tw:text-muted tw:text-[.88rem] tw:flex tw:flex-wrap tw:items-center",
  "tw:gap-[4px_8px] tw:[&_>_span_+_span::before]:[content:var(--char-b7)]",
  "tw:[&_>_span_+_span::before]:mr-2 tw:[&_>_span_+_span::before]:text-line-2 tw:[&.aa-bad]:text-bad",
].join(" ");
export const FL_TABLE = [
  "aa-fl-table tw:border tw:border-line tw:rounded-[14px] tw:bg-surface tw:overflow-hidden",
  "tw:[box-shadow:0_1px_2px_rgba(43,38,34,.04),0_8px_24px_rgba(43,38,34,.04)]",
].join(" ");
export const FL_HEAD = [
  "aa-fl-head tw:grid tw:items-center tw:gap-3.5 tw:px-4.5",
  "tw:grid-cols-[minmax(0,1fr)_9.5em_4.6em_4.4em_4.8em_5.4em]",
  "tw:[.aa-with-panel_&]:grid-cols-[minmax(0,1fr)_9.5em_4.6em_4.4em] tw:pt-2.5 tw:pb-2.5 tw:border-b",
  "tw:border-b-line tw:[@media(max-width:900px)]:grid-cols-[minmax(0,1fr)_auto_5.4em]",
  "tw:[@media(max-width:900px)]:[.aa-with-panel_&:is(html_*)]:grid-cols-[minmax(0,1fr)_auto_5.4em]",
].join(" ");
export const FL_COL = [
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
export const FL_ROWS = "aa-fl-rows tw:m-0 tw:p-0 tw:list-none";
export const FL_ROW = [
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
export const FL_WHO = "aa-fl-who tw:min-w-0 tw:flex tw:flex-col tw:gap-[1px] tw:py-[9px] tw:px-0";
export const SKEL = [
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
export const FL_SEARCH = [
  "aa-fl-search tw:flex tw:flex-wrap tw:items-center tw:gap-2.5 tw:[&_input]:[flex:1_1_320px]",
  "tw:[&_input]:min-w-0 tw:[&_input]:h-9.5 tw:[&_input]:py-0 tw:[&_input]:px-3 tw:[&_input]:border",
  "tw:[&_input]:border-line-2 tw:[&:is(html_*)_input]:rounded-[10px] tw:[&_input]:bg-surface",
  "tw:[&:is(html_*)_input]:text-ink",
].join(" ");
export const FL_VIEWS = [
  "aa-fl-views tw:[&]:p-[3px] tw:[&]:border-0 tw:[&]:rounded-[10px] tw:[&]:bg-paper-2 tw:gap-0.5",
  "tw:[&_button]:inline-flex tw:[&_button]:items-center tw:[&_button]:gap-1.5",
  "tw:[&:is(html_*)_button]:py-[5px] tw:[&:is(html_*)_button]:px-3 tw:[&:is(html_*)_button]:rounded-lg",
  "tw:[&:is(html_*):is(html_*)_button]:text-[.85rem] tw:[&:is(html_*):is(html_*)_button]:text-muted",
  "tw:[&:is(html_*)_button.aa-on]:bg-surface tw:[&:is(html_*)_button.aa-on]:text-ink",
  "tw:[&_button.aa-on]:font-medium tw:[&_button.aa-on]:[box-shadow:0_1px_2px_rgba(43,38,34,.12)]",
].join(" ");
export const FL_STATUS = [
  "aa-fl-status tw:inline-flex tw:items-center tw:gap-1.5 tw:pt-0.5 tw:pr-2.5 tw:pb-0.5 tw:pl-2",
  "tw:rounded-full tw:whitespace-nowrap tw:text-[.8rem] tw:font-medium tw:text-muted tw:bg-paper-2",
  "tw:[&.aa-tone-bad]:text-bad tw:[&.aa-tone-bad]:bg-bad-soft tw:[&.aa-tone-warn]:text-warn",
  "tw:[&.aa-tone-warn]:[background:color-mix(in_srgb,var(--warn)_12%,var(--surface))]",
  "tw:[&.aa-tone-ok]:text-ok",
  "tw:[&.aa-tone-ok]:[background:color-mix(in_srgb,var(--ok)_11%,var(--surface))]",
].join(" ");
export const FL_STATUS_DOT = [
  "aa-fl-status-dot tw:flex-none tw:w-[7px] tw:h-[7px] tw:rounded-[50%] tw:bg-line-2",
  "tw:[.aa-tone-bad_>_&]:bg-bad tw:[&.aa-tone-bad]:bg-bad tw:[.aa-tone-warn_>_&]:bg-warn",
  "tw:[&.aa-tone-warn]:bg-warn tw:[.aa-tone-ok_>_&]:bg-ok tw:[&.aa-tone-ok]:bg-ok",
  "tw:[.aa-tone-idle_>_&]:[background:none] tw:[.aa-tone-idle_>_&]:[border:1.5px_solid_var(--muted)]",
  "tw:[&.aa-tone-idle]:[background:none] tw:[&.aa-tone-idle]:[border:1.5px_solid_var(--muted)]",
  "tw:[.aa-fl-fixes_li_&]:mt-[7px]",
].join(" ");
export const FL_OPEN = "aa-fl-open tw:absolute tw:inset-0 tw:w-full tw:border-0 tw:[background:none] tw:cursor-pointer";
export const FL_NAME = [
  "aa-fl-name tw:flex tw:items-baseline tw:gap-2 tw:min-w-0 tw:[&_a]:font-mono tw:[&_a]:font-semibold",
  "tw:[&_a]:text-ink tw:[&_a]:no-underline tw:[&_a]:overflow-hidden tw:[&_a]:text-ellipsis",
  "tw:[&_a]:whitespace-nowrap tw:[&_a]:[font-variant-ligatures:none] tw:[&_a:hover]:text-accent",
  "tw:[&_a:hover]:underline tw:[@media(max-width:900px)]:[&:is(html_*)_a]:whitespace-normal",
  "tw:[@media(max-width:900px)]:[&_a]:[overflow-wrap:anywhere]",
].join(" ");
export const FL_RT =
  "aa-fl-rt tw:text-[.78rem] tw:text-muted tw:[&.aa-tone-warn]:text-warn tw:[&.aa-tone-bad]:text-bad";
export const FL_NUM = [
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
export const FL_ANALYZE = [
  "aa-fl-analyze tw:flex tw:flex-wrap tw:gap-2 tw:[&:is(html_*)_a]:inline-flex tw:[&_a]:items-center",
  "tw:[&_a]:py-0 tw:[&_a]:px-4 tw:[&_a]:no-underline",
].join(" ");
export const FL_ANALYZE_GO = [
  "aa-fl-analyze-go tw:[.aa-fl_&]:[flex:1_1_160px] tw:[.aa-fl_&]:inline-flex tw:[.aa-fl_&]:items-center",
  "tw:[.aa-fl_&]:justify-center tw:[.aa-fl_&]:gap-2 tw:[.aa-fl_&]:h-10.5 tw:[.aa-fl_&]:border-0",
  "tw:[.aa-fl_&]:rounded-[11px] tw:[.aa-fl_&]:bg-ink tw:[.aa-fl_&]:text-page tw:[.aa-fl_&]:font-medium",
  "tw:[.aa-fl_&]:cursor-pointer tw:[.aa-fl_&]:[transition:transform_.1s,opacity_.15s]",
  "tw:[.aa-fl_&:hover]:opacity-88 tw:[.aa-fl_&:active]:[transform:translateY(1px)]",
].join(" ");
export const FL_ANALYZING = "aa-fl-analyzing tw:flex tw:flex-col tw:gap-2.5 tw:text-[.88rem]";
export const FL_BAR = `aa-fl-bar tw:relative tw:h-1 tw:rounded-xs tw:bg-paper-2 tw:overflow-hidden ${STROKES}`;
export const FL_FIXES = [
  "aa-fl-fixes tw:flex tw:flex-col tw:gap-1 tw:[animation:aa-fade-in_.2s_ease_both] tw:[&_h3]:m-0",
  "tw:[&_h3]:text-[.95rem] tw:[&_h3]:font-semibold tw:[&_ul]:my-0 tw:[&_ul]:-mx-2.5 tw:[&_ul]:p-0",
  "tw:[&_ul]:list-none tw:[&_li_a]:flex tw:[&_li_a]:items-start tw:[&_li_a]:gap-2.5",
  "tw:[&_li_a]:py-[9px] tw:[&_li_a]:px-2.5 tw:[&_li_a]:rounded-[9px] tw:[&_li_a]:text-ink",
  "tw:[&_li_a]:no-underline tw:[&_li_a]:text-[.88rem] tw:[&_li_a]:leading-[1.45]",
  "tw:[&_li_a:hover]:bg-paper tw:[&_li_svg]:flex-none tw:[&_li_svg]:mt-[3px] tw:[&_li_svg]:text-muted",
  "tw:motion-reduce:[animation:none]",
].join(" ");
export const LINK_BUTTON = [
  "aa-link-button tw:[.aa-fl_&]:border-0 tw:[.aa-fl_&]:[background:none] tw:[.aa-fl_&]:p-0",
  "tw:[.aa-fl_&]:text-muted tw:[.aa-fl_&]:text-[.8rem] tw:[.aa-fl_&]:cursor-pointer",
  "tw:[.aa-fl_&:hover]:text-ink tw:[.aa-fl_&:hover]:underline",
].join(" ");
export const FL_CLEAR = [
  "aa-fl-clear tw:flex tw:items-center tw:gap-2 tw:m-0 tw:p-3 tw:rounded-[10px] tw:text-ok",
  "tw:[background:color-mix(in_srgb,var(--ok)_10%,var(--surface))] tw:text-[.88rem]",
].join(" ");
export const FL_DEEPER = [
  "aa-fl-deeper tw:inline-flex tw:items-center tw:gap-1.5 tw:mt-2 tw:font-medium tw:text-accent tw:no-underline",
  "tw:hover:underline",
].join(" ");
export const FL_PANEL = [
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
export const FL_FACTS = [
  "aa-fl-facts tw:grid tw:grid-cols-[repeat(3,minmax(0,1fr))] tw:gap-[14px_12px] tw:m-0 tw:py-4 tw:px-0",
  "tw:border-t tw:border-t-line tw:border-b tw:border-b-line tw:[&_dt]:text-muted",
  "tw:[&_dt]:text-[.78rem] tw:[&_dd]:mt-0.5 tw:[&_dd]:mx-0 tw:[&_dd]:mb-0 tw:[&_dd]:font-semibold",
  "tw:[&_dd]:[font-variant-numeric:tabular-nums]",
  "tw:[@media(max-width:900px)]:grid-cols-[repeat(2,minmax(0,1fr))]",
].join(" ");
export const FL_BODY = [
  "aa-fl-body tw:grid tw:grid-cols-[minmax(0,1fr)] tw:gap-5 tw:[align-items:start]",
  "tw:[&.aa-with-panel]:grid-cols-[minmax(0,3fr)_minmax(320px,2fr)]",
  "tw:[@media(max-width:900px)]:[&:is(html_*).aa-with-panel]:grid-cols-[minmax(0,1fr)]",
].join(" ");
export const FL = [
  "aa-fl tw:flex tw:flex-col tw:gap-4",
  "tw:[&_:is(a,button,select,input):focus-visible]:[outline:2px_solid_var(--focus)]",
  "tw:[&_:is(a,button,select,input):focus-visible]:[outline-offset:2px]",
  "tw:[&:is(html_*)_:is(a,button,select,input):focus-visible]:rounded-md",
  "tw:[&:is(html_*)_button]:[font:inherit] tw:[&:is(html_*)_button]:text-inherit",
  "tw:[&_select]:[font:inherit] tw:[&_select]:text-inherit tw:[&_input]:[font:inherit]",
  "tw:[&_input]:text-inherit",
].join(" ");
export const FL_TOP = [
  "aa-fl-top tw:flex tw:flex-wrap tw:items-end tw:justify-between tw:gap-[12px_24px]",
  "tw:[&:is(html_*)_h1]:mb-0.5 tw:has-[section.aa-access]:justify-center",
].join(" ");
export const FL_AGAIN = [
  "aa-fl-again tw:[&_svg]:[transition:transform_.2s]",
  "tw:[&.aa-on_svg]:[animation:spin_1s_linear_infinite] tw:disabled:opacity-75",
  "tw:disabled:cursor-default tw:motion-reduce:[&.aa-on_svg]:[animation:none]",
].join(" ");
export const FL_EMPTY = [
  "aa-fl-empty tw:m-0 tw:p-5.5 tw:text-muted tw:border tw:border-dashed tw:border-line-2",
  "tw:rounded-[14px]",
].join(" ");
