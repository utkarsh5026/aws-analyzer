/** How a notice in the corner looks, whatever it's about: a finished command's, a watched thing's. */

export const NOTICE = [
  "aa-notice tw:relative tw:overflow-hidden tw:flex tw:items-start tw:gap-2.5 tw:py-[11px] tw:px-3 tw:[pointer-events:auto] tw:border",
  "tw:border-line tw:border-l-3 tw:border-l-accent tw:rounded-[10px] tw:bg-surface",
  "tw:[box-shadow:0_10px_28px_rgba(43,38,34,.14)] tw:[animation:aa-notice-in_.25s_ease_both]",
  "tw:[:root[data-theme='dark']_&]:[box-shadow:0_10px_28px_rgba(0,0,0,.45)] tw:[&.aa-bad]:border-l-bad",
  "tw:[&_img]:flex-none tw:[&_img]:mt-0.5 tw:[&_img]:rounded-sm tw:motion-reduce:[animation:none]",
].join(" ");
export const NOTICE_TEXT = [
  "aa-notice-text tw:flex tw:flex-1 tw:flex-col tw:gap-[1px] tw:min-w-0 tw:text-[.82rem]",
  "tw:[&_strong]:text-[.86rem] tw:[.aa-notice.aa-bad_&_strong]:text-bad tw:[&_code]:overflow-hidden",
  "tw:[&_code]:text-ellipsis tw:[&_code]:whitespace-nowrap tw:[&_code]:[font:.78rem_var(--mono)]",
  "tw:[&_>_span]:text-muted",
].join(" ");
export const NOTICE_GO = [
  "aa-notice-go tw:inline-flex tw:items-center tw:gap-1 tw:mt-1 tw:text-accent tw:font-semibold",
  "tw:no-underline tw:hover:underline",
].join(" ");
