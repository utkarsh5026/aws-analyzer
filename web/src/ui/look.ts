/**
 * The look of the page's parts that many components draw (buttons, chips, the status line ...): each is the part's
 * aa- name, which tests and other rules find it by, then its Tailwind utilities.
 */

export const CHIP = [
  "aa-chip",
  "tw:[:where(&)]:[transition:background-color_.12s_ease,border-color_.12s_ease,color_.12s_ease]",
  "tw:motion-reduce:[:where(&):is(html_*)]:[transition:none] tw:[.aa-runs-chips_&:disabled]:opacity-45",
  "tw:[.aa-runs-chips_&:disabled]:cursor-default tw:inline-flex tw:items-center tw:gap-[7px] tw:py-1",
  "tw:px-3 tw:border tw:border-line-2 tw:rounded-sm tw:bg-surface tw:text-[.85rem] tw:cursor-pointer",
  "tw:[&_img]:w-4 tw:[&_img]:h-4 tw:[&_img]:rounded-[3px] tw:hover:border-accent tw:[&.aa-on]:bg-ink",
  "tw:[&:is(html_*).aa-on]:border-ink tw:[&.aa-on]:text-page tw:[.aa-s3-search_&]:py-[3px]",
  "tw:[.aa-s3-search_&]:px-2.5 tw:[.aa-s3-search_&]:[font:.78rem_var(--mono)]",
  "tw:[.aa-setting-common_&]:text-[.8rem]",
  "tw:[:where(&):is(html_*).aa-kb-chip-bad:not(.aa-on)]:border-bad",
  "tw:[:where(&).aa-kb-chip-bad:not(.aa-on)]:text-bad",
  "tw:[:where(&):is(html_*).aa-kb-chip-warn:not(.aa-on)]:border-warn",
  "tw:[:where(&).aa-kb-chip-warn:not(.aa-on)]:text-warn",
].join(" ");

export const GHOST = [
  "aa-ghost tw:[:where(&)]:[font-family:inherit]",
  "tw:[:where(&)]:[transition:background-color_.12s_ease,border-color_.12s_ease,color_.12s_ease]",
  "tw:motion-reduce:[:where(&):is(html_*)]:[transition:none] tw:[.aa-otabs-head_&]:text-[.75rem]",
  "tw:[.aa-otabs-head_&]:font-normal tw:[.aa-otabs-head_&]:py-[1px] tw:[.aa-otabs-head_&]:px-2",
  "tw:[.aa-otabs-foot_&]:text-[.78rem] tw:[.aa-notice_&]:py-0.5 tw:[.aa-notice_&]:px-1 tw:[&]:py-[3px]",
  "tw:[&]:px-2.5 tw:border tw:border-line-2 tw:rounded-md tw:bg-surface tw:text-muted",
  "tw:[&]:text-[.8rem] tw:cursor-pointer tw:hover:border-accent tw:[&:is(html_*):hover]:text-accent",
  "tw:[.aa-pagetitle_&]:ml-auto tw:[.aa-pagetitle_&]:text-[.8rem] tw:[.aa-pagetitle_&]:font-normal",
  "tw:[.aa-log-actions_&:is(html_*)]:[border-color:var(--log-rule)]",
  "tw:[.aa-log-actions_&]:[background:transparent]",
  "tw:[.aa-log-actions_&:is(html_*):is(html_*)]:[color:var(--log-ink)] tw:[.aa-results-head_&]:ml-auto",
  "tw:[.aa-results-head_&]:inline-flex tw:[.aa-results-head_&]:items-center",
  "tw:[.aa-results-head_&]:gap-1.5 tw:[.aa-job_&]:[grid-area:stop] tw:[.aa-live-head_&]:ml-auto",
  "tw:[.aa-attention-meta_&]:ml-auto tw:[&.aa-off]:opacity-45 tw:[&.aa-off]:cursor-default",
  "tw:[&.aa-off]:pointer-events-none tw:[&:is(a)]:inline-block tw:[&:is(a)]:no-underline",
  "tw:[.aa-s3-actions_&]:inline-flex tw:[.aa-s3-actions_&]:items-center tw:[.aa-s3-actions_&]:gap-1.5",
  "tw:[.aa-s3-actions_&]:h-8 tw:[.aa-s3-actions_&]:py-0 tw:[.aa-s3-actions_&]:px-2.5",
  "tw:[.aa-s3-actions_&]:no-underline",
  "tw:[.aa-s3-actions_&:has(>_.aa-icon-alone:only-child)]:justify-center",
  "tw:[.aa-s3-actions_&:has(>_.aa-icon-alone:only-child)]:w-8",
  "tw:[.aa-s3-actions_&:has(>_.aa-icon-alone:only-child)]:p-0 tw:[.aa-s3-steps_&]:inline-flex",
  "tw:[.aa-s3-steps_&]:items-center tw:[.aa-s3-steps_&]:justify-center tw:[.aa-s3-steps_&]:w-7",
  "tw:[.aa-s3-steps_&]:h-7 tw:[.aa-s3-steps_&]:p-0 tw:[.aa-s3-picks_&]:py-[3px]",
  "tw:[.aa-s3-picks_&]:px-2.5",
  "tw:[.aa-pf-stretch_&]:py-0.5 tw:[.aa-pf-stretch_&]:px-2",
  "tw:[.aa-pf-stretch_&]:text-[.78rem] tw:[.aa-plan-card_>_&]:[align-self:flex-start]",
].join(" ");

export const SEG = [
  "aa-seg",
  "tw:[:where(&_button)]:[transition:background-color_.12s_ease,border-color_.12s_ease,color_.12s_ease]",
  "tw:motion-reduce:[:where(&_button):is(html_*)]:[transition:none] tw:inline-flex tw:flex-none tw:m-0",
  "tw:p-0 tw:border tw:border-line-2 tw:rounded-lg tw:overflow-hidden tw:bg-surface",
  "tw:[&_button]:min-h-[26px] tw:[&_button]:py-0 tw:[&_button]:px-2.5 tw:[&_button]:border-0 tw:[&_button]:[background:none]",
  "tw:[&_button]:text-muted tw:[&_button]:text-[.8rem] tw:[&_button]:cursor-pointer",
  "tw:[&_button.aa-on]:bg-ink tw:[&_button.aa-on]:text-page",
].join(" ");

export const HEAD = [
  "aa-head tw:[:where(&)_:is(code,kbd,pre)]:font-mono tw:[:where(&)_:is(code,kbd,pre)]:text-[.9em]",
  "tw:[:where(&)_a]:text-accent tw:[&_h1]:mt-0 tw:[&_h1]:mx-0 tw:[&_h1]:mb-1.5 tw:[&_h1]:text-[1.7rem]",
  "tw:[&_h1]:font-semibold tw:[&_h1]:[letter-spacing:-.022em] tw:[&_h1_code]:text-[.92em]",
  "tw:[.aa-fl-top_&]:m-0 tw:[.aa-fl-top_&]:has-[section.aa-access]:basis-full",
].join(" ");

export const STATUS = [
  "aa-status tw:[:where(&)_:is(code,kbd,pre)]:font-mono tw:[:where(&)_:is(code,kbd,pre)]:text-[.9em]",
  "tw:[:where(&):is(html_*)_button]:[font:inherit] tw:[:where(&)_button]:text-inherit tw:flex",
  "tw:flex-wrap tw:items-center tw:gap-2.5 tw:mb-2.5 tw:text-muted tw:text-[.85rem]",
  "tw:[&_code]:text-ink tw:[&.aa-bad]:text-bad tw:[&.aa-running]:block",
].join(" ");

/** A ring with a tail that surges and settles: something is being read. Still, an arc, under reduced motion. */
export const SPIN = [
  "aa-spin tw:[.aa-otab-link_&]:w-3.5 tw:[.aa-otab-link_&]:h-3.5 tw:[.aa-otab-link_&]:flex-none",
  "tw:inline-block tw:w-3.5 tw:h-3.5 tw:rounded-[50%] tw:flex-none",
  "tw:[background:conic-gradient(from_0deg,transparent_0_10%,color-mix(in_srgb,var(--accent)_25%,transparent)_40%,var(--accent))]",
  "tw:[mask:radial-gradient(farthest-side,transparent_calc(100%_-_2px),#000_calc(100%_-_1.5px))]",
  "tw:[animation:spin_.85s_cubic-bezier(.45,.15,.55,.85)_infinite] tw:motion-reduce:[animation:none]",
  "tw:[.aa-fl-step_&]:w-[11px] tw:[.aa-fl-step_&]:h-[11px]",
].join(" ");

/** Words that say what's being read, with a light sweeping through them; plain muted words under reduced motion. */
export const SHINE = [
  "aa-shine tw:text-transparent tw:[background-clip:text] tw:[-webkit-background-clip:text]",
  "tw:[background-image:linear-gradient(90deg,var(--muted)_0_40%,var(--ink)_50%,var(--muted)_60%_100%)]",
  "tw:[background-size:250%_100%] tw:[animation:aa-shine_2.2s_linear_infinite]",
  "tw:motion-reduce:[animation:none] tw:motion-reduce:[background-image:none] tw:motion-reduce:text-muted",
].join(" ");

export const LOADING = `aa-loading tw:p-6 tw:w-fit ${SHINE}`;

/** A bar's two strokes chasing each other while how much is left isn't known (on the track's ::before and ::after;
 * the track is positioned and clips them). Under reduced motion, a faint full bar. */
export const STROKES = [
  "tw:before:[content:''] tw:before:absolute tw:before:top-0 tw:before:bottom-0 tw:before:rounded-[inherit]",
  "tw:before:bg-accent tw:before:[animation:aa-stroke-long_2.1s_cubic-bezier(.65,.815,.735,.395)_infinite]",
  "tw:after:[content:''] tw:after:absolute tw:after:top-0 tw:after:bottom-0 tw:after:rounded-[inherit]",
  "tw:after:bg-accent tw:after:left-[-200%] tw:after:right-full",
  "tw:after:[animation:aa-stroke-short_2.1s_cubic-bezier(.165,.84,.44,1)_1.15s_infinite]",
  "tw:motion-reduce:before:[animation:none] tw:motion-reduce:before:left-0 tw:motion-reduce:before:right-0",
  "tw:motion-reduce:before:opacity-40 tw:motion-reduce:after:hidden",
].join(" ");

/** A skeleton bar: one diagonal light passes over every bar on the page at once, fixed to the page, so the rows read as
 * one block rather than many blinking bits. Still under reduced motion. */
export const SHEEN = [
  "aa-sheen",
  "tw:[background:linear-gradient(100deg,var(--paper-2)_30%,var(--glint)_50%,var(--paper-2)_70%)_0_0/300%_100%_fixed_var(--paper-2)]",
  "tw:[animation:aa-sweep_1.8s_ease-in-out_infinite] tw:motion-reduce:[animation:none]",
].join(" ");

/** A line that rises into place, one after another by its --aa-row (the first few only): rows taking a skeleton's
 * place. */
export const RISE = [
  "tw:[animation:aa-rise_.4s_cubic-bezier(.2,.8,.2,1)_both]",
  "tw:[animation-delay:calc(min(var(--aa-row,0),8)_*_45ms)] tw:motion-reduce:[animation:none]",
].join(" ");

export const CRUMBS = [
  "aa-crumbs tw:mt-0 tw:mx-0 tw:mb-1.5 tw:text-muted tw:text-[.85rem] tw:[&_a]:text-muted",
  "tw:[&_a]:no-underline tw:[&_a:hover]:text-accent",
].join(" ");

export const RUN = [
  "aa-run tw:inline-flex tw:items-center tw:gap-1.5 tw:py-[7px] tw:px-4.5 tw:border-0 tw:rounded-lg",
  "tw:bg-accent tw:text-surface tw:font-semibold tw:cursor-pointer tw:hover:bg-accent-deep",
  "tw:disabled:opacity-60 tw:disabled:cursor-default tw:[.aa-s3-path_&]:py-[3px]",
  "tw:[.aa-s3-path_&]:px-3.5 tw:[.aa-s3-path_&]:text-[.82rem] tw:[.aa-s3-picks_&]:py-[3px]",
  "tw:[.aa-s3-picks_&]:px-3 tw:[.aa-s3-picks_&]:text-[.82rem] tw:[.aa-fz_&]:py-[3px] tw:[.aa-fz_&]:px-3",
  "tw:[.aa-fz_&]:text-[.82rem]",
].join(" ");

export const B_H = [
  "aa-b-h tw:[&:is(html_*)]:mt-0 tw:[&:is(html_*)]:mx-0 tw:[&:is(html_*)]:mb-1.5 tw:text-[.95rem]",
  "tw:font-semibold",
].join(" ");

export const B_NOTE = [
  "aa-b-note tw:m-0 tw:py-1",
  "tw:[&.aa-b-warn_.aa-b-lead]:text-warn tw:[&.aa-b-ok_.aa-b-lead]:text-ok",
].join(" ");

export const LEVEL = [
  "aa-level tw:[.aa-b-finding_&]:mt-0.5 tw:[:where(&).aa-level-info]:text-muted tw:[justify-self:start]",
  "tw:text-[.74rem] tw:leading-[1.7]",
  "tw:text-muted tw:[:where(&).aa-level-bad]:text-bad",
  "tw:[:where(&).aa-level-warn]:text-warn",
  "tw:[.aa-ov-finding_&]:[align-self:flex-start]",
].join(" ");

export const B_PRE = [
  "aa-b-pre tw:relative tw:[&_pre]:m-0 tw:[&_pre]:py-2.5 tw:[&_pre]:px-3 tw:[&_pre]:overflow-x-auto",
  "tw:[&_pre]:border tw:[&_pre]:border-line tw:[&:is(html_*)_pre]:rounded-lg tw:[&_pre]:bg-paper",
  "tw:[&_pre]:leading-[1.5] tw:[.aa-why-step_&]:mt-2",
].join(" ");

export const B_WRAP = [
  "aa-b-wrap tw:[.aa-b-pre_&:is(pre)]:whitespace-pre-wrap",
  "tw:[.aa-b-pre_&:is(pre)]:[overflow-wrap:anywhere]",
].join(" ");

export const B_FOLD = [
  "aa-b-fold tw:border tw:border-line tw:rounded-lg tw:py-1.5 tw:px-3",
  "tw:[&_>_summary]:cursor-pointer tw:[&_>_summary]:font-semibold tw:[&_>_summary]:text-[.92rem]",
  "tw:[&[open]_>_summary]:mb-2",
].join(" ");

export const PILL = [
  "aa-pill tw:inline-block tw:text-[.78rem]",
  "tw:leading-[1.6] tw:whitespace-nowrap tw:[&.aa-tone-warn]:text-warn",
  "tw:[&.aa-tone-bad]:text-bad tw:[&.aa-tone-ok]:text-ok",
  "tw:[.aa-run-row_&]:[justify-self:start]",
  "tw:[.aa-err-cause_&]:[grid-area:state] tw:[.aa-err-fate_&]:[align-self:flex-start]",
  "tw:[.aa-err-fate.aa-tone-bad_&]:text-bad",
  "tw:[.aa-err-fate.aa-tone-warn_&]:text-warn",
  "tw:[.aa-kb-file_&]:[justify-self:start] tw:[.aa-kb-file_&]:whitespace-nowrap",
].join(" ");

export const SR = [
  "aa-sr tw:absolute tw:w-[1px] tw:h-[1px] tw:overflow-hidden tw:[clip-path:inset(50%)]",
  "tw:whitespace-nowrap",
].join(" ");

export const PAGETITLE = [
  "aa-pagetitle tw:flex tw:items-center tw:gap-3 tw:flex-wrap tw:[&_img]:w-7.5 tw:[&_img]:h-7.5",
  "tw:[&_img]:rounded-md",
  "tw:[&_.aa-region-tag]:text-[.85rem] tw:[&_.aa-region-tag]:font-normal tw:[&_.aa-region-tag]:text-muted",
  "tw:[&:is(html_*)_.aa-region-tag_img]:w-[18px] tw:[&:is(html_*)_.aa-region-tag_img]:h-[13px]",
  "tw:[&:is(html_*)_.aa-region-tag_img]:rounded-[2px]",
].join(" ");

export const PAGETABS = [
  "aa-pagetabs tw:sticky tw:top-[var(--bar)] tw:z-3 tw:flex tw:gap-0.5 tw:mt-4.5 tw:mx-0 tw:mb-0 tw:border-b",
  "tw:border-b-line tw:bg-page tw:overflow-x-auto tw:[scrollbar-width:thin] tw:[&_a]:py-2",
  "tw:[&_a]:px-3.5 tw:[&_a]:border-b-2 tw:[&_a]:border-b-transparent tw:[&_a]:text-muted",
  "tw:[&_a]:text-[.92rem] tw:[&_a]:no-underline tw:[&_a]:whitespace-nowrap tw:[&_a]:flex-none",
  "tw:[&_a:hover]:text-ink tw:[&_a.aa-on]:text-ink tw:[&_a]:relative",
  "tw:[&_a.aa-on::after]:absolute tw:[&_a.aa-on::after]:[content:''] tw:[&_a.aa-on::after]:inset-x-0",
  "tw:[&_a.aa-on::after]:-bottom-0.5 tw:[&_a.aa-on::after]:h-0.5 tw:[&_a.aa-on::after]:bg-accent",
  "tw:[&_a.aa-on::after]:[transform-origin:0_0]",
  "tw:[&_a.aa-on]:font-semibold tw:[&_a:focus-visible]:[outline:2px_solid_var(--focus)]",
  "tw:[&_a:focus-visible]:[outline-offset:-2px] tw:[&_a:focus-visible]:[border-radius:6px_6px_0_0]",
].join(" ");

export const LABEL = [
  "aa-label tw:m-0 tw:text-muted tw:text-[.8rem] tw:font-semibold",
  "tw:[.aa-browse_&]:pt-0 tw:[.aa-browse_&]:px-2 tw:[.aa-browse_&]:pb-2",
  "tw:[.aa-checked_&]:pt-0 tw:[.aa-checked_&]:px-2 tw:[.aa-checked_&]:pb-1.5 tw:[.aa-look-check_&]:mb-1",
].join(" ");

export const QUIET = [
  "aa-quiet tw:text-muted tw:text-[.85rem] tw:[.aa-err-chart_>_&]:mt-0 tw:[.aa-err-chart_>_&]:mx-0",
  "tw:[.aa-err-chart_>_&]:mb-1.5 tw:[.aa-err-panel_>_&]:m-0 tw:[.aa-code-row_&]:ml-auto",
  "tw:[.aa-code-row_&]:text-[.74rem] tw:[.aa-code-row_&]:whitespace-nowrap",
  "tw:[.aa-cm-marklist_&]:text-[.74rem] tw:[.aa-cm-marklist_&]:whitespace-nowrap",
  "tw:[.aa-cm-outline_&]:ml-auto tw:[.aa-cm-outline_&]:text-[.74rem]",
  "tw:[.aa-cm-outline_&]:whitespace-nowrap tw:[.aa-cm-marklist_&]:[flex-basis:100%]",
  "tw:[.aa-cm-marklist_&]:ml-0 tw:[.aa-cm-marklist_&]:pl-4 tw:[.aa-goto-list_&]:min-w-0",
  "tw:[.aa-goto-list_&]:overflow-hidden tw:[.aa-goto-list_&]:text-ellipsis",
  "tw:[.aa-goto-list_&]:whitespace-nowrap",
].join(" ");

export const S3_READING = "aa-s3-reading tw:flex tw:items-center tw:gap-2 tw:text-muted tw:text-[.86rem]";

export const CHART = [
  "aa-chart tw:w-full tw:h-[190px] tw:[&.aa-skeleton]:rounded-lg tw:[&.aa-skeleton]:bg-paper",
  "tw:[&_.recharts-surface:focus]:[outline:none] tw:[&.aa-runs-chart]:h-[240px]",
  "tw:[&.aa-runs-chart]:[cursor:crosshair] tw:[&.aa-runs-chart]:select-none",
  "tw:[&.aa-runs-chart]:[touch-action:none]",
].join(" ");

export const OV = [
  "aa-ov tw:flex tw:flex-col tw:gap-4.5 tw:mt-4.5",
  "tw:[&_:is(a,button):focus-visible]:[outline:2px_solid_var(--focus)]",
  "tw:[&_:is(a,button):focus-visible]:[outline-offset:2px]",
  "tw:[&_:is(a,button):focus-visible]:rounded-md",
  "tw:[&_a:not(.aa-ghost,.aa-run,.aa-chip,.aa-ov-node-name,.aa-ov-go)]:text-accent",
  "tw:[&_a:not(.aa-ghost,.aa-run,.aa-chip,.aa-ov-node-name,.aa-ov-go):hover]:text-accent-deep",
].join(" ");

export const OV_H = "aa-ov-h tw:mt-0 tw:mx-0 tw:mb-2 tw:text-[.95rem] tw:font-semibold";

/** One of the Overview's panels: a surface with a hairline and soft corners, nothing louder. */
export const OV_PANEL = "aa-ov-panel tw:bg-surface tw:border tw:border-line tw:rounded-xl tw:py-3.5 tw:px-4.5";

/** A panel's head: its title, and a quiet note on the right. */
export const OV_PANEL_HEAD = [
  "aa-ov-panel-head tw:flex tw:items-baseline tw:justify-between tw:gap-3 tw:mb-1.5 tw:[&_h2]:m-0",
  "tw:[&_h2]:text-[.92rem] tw:[&_h2]:font-semibold tw:[&_span]:text-muted tw:[&_span]:text-[.78rem]",
].join(" ");

/** A part of the Overview that rises into place when the page is drawn, after the parts before it (--aa-step). */
export const OV_ENTER = [
  "tw:motion-safe:[animation:aa-rise_.55s_cubic-bezier(.2,.7,.2,1)_both]",
  "tw:[animation-delay:calc(var(--aa-step,0)_*_70ms)]",
].join(" ");

export const PLAN = [
  "aa-plan tw:[.aa-pagetabs_+_&]:mt-5 tw:flex tw:flex-col tw:gap-4 tw:min-w-0 tw:[&:is(html_*)_h3]:mt-0 tw:[&:is(html_*)_h3]:mx-0",
  "tw:[&:is(html_*)_h3]:mb-2 tw:[&_h3]:text-[1rem] tw:[&_h3]:font-semibold",
].join(" ");

export const PLAN_NOTE = "aa-plan-note tw:m-0 tw:text-muted tw:text-[.9rem]";

/** The numbers a plan rests on, as one ruled row. */
export const PLAN_CARDS = [
  "aa-plan-cards",
  "tw:grid tw:grid-cols-[repeat(auto-fit,minmax(150px,1fr))] tw:gap-x-6 tw:m-0 tw:border-y tw:border-line-2",
  "tw:[&_div]:py-3 tw:[&_dt]:text-muted tw:[&_dt]:text-[.78rem] tw:[&_dd]:mt-0.5 tw:[&_dd]:mx-0 tw:[&_dd]:mb-0",
  "tw:[&_dd]:text-[1.35rem] tw:[&_dd]:leading-snug tw:[&_dd]:font-semibold tw:[&_dd]:[letter-spacing:-.02em]",
].join(" ");

/** A tab pinned beside Home (Watch, the code editor): it can't be closed. */
export const PINNED_TAB = [
  "aa-tab tw:flex tw:items-center tw:flex-none tw:h-[34px] tw:border tw:border-transparent",
  "tw:border-b-0 tw:[border-radius:8px_8px_0_0] tw:hover:bg-paper-2 tw:[&:is(html_*).aa-on]:bg-page",
  "tw:[&.aa-on]:border-line",
].join(" ");
export const PINNED_TAB_LINK = [
  "aa-tab-link tw:flex tw:items-center tw:gap-2 tw:self-stretch tw:whitespace-nowrap tw:px-3 tw:text-muted tw:no-underline",
  "tw:text-[.84rem] tw:[.aa-tab.aa-on_&]:text-ink tw:[.aa-tab.aa-on_&]:font-semibold",
].join(" ");
