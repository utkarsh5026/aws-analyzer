/** The look of what the upload and copy panel's parts share. */

export const AR_TITLE =
  "aa-ar-title tw:m-0 tw:text-[1.06rem] tw:leading-[1.35] tw:font-semibold tw:[text-wrap:balance]";
export const AR_SUB = "aa-ar-sub tw:mt-1 tw:mx-0 tw:mb-0 tw:text-muted tw:text-[.85rem] tw:[overflow-wrap:anywhere]";
export const AR_LABEL = "aa-ar-label tw:mt-4 tw:mx-0 tw:mb-1.5 tw:text-[.84rem] tw:font-semibold tw:text-muted";
export const AR_CARD = "aa-ar-card tw:mt-3 tw:py-3 tw:px-3.5 tw:border tw:border-line tw:rounded-[9px] tw:bg-surface";
/** A button that reads as a link in a sentence. */
export const AR_LINK = [
  "aa-ar-link tw:p-0 tw:border-0 tw:[background:none] tw:[font:inherit] tw:text-accent tw:cursor-pointer",
  "tw:underline tw:[text-underline-offset:2px] tw:[overflow-wrap:anywhere] tw:text-left",
].join(" ");
/** The panel's segmented choice, its pick in the accent's own tint. */
export const AR_SEG = [
  "aa-ar-seg tw:inline-flex tw:flex-none tw:m-0 tw:p-0 tw:border tw:border-line-2 tw:rounded-lg tw:overflow-hidden",
  "tw:bg-surface tw:[&_button]:inline-flex tw:[&_button]:items-center tw:[&_button]:gap-1.5 tw:[&_button]:py-1",
  "tw:[&_button]:px-2.5 tw:[&_button]:border-0 tw:[&_button]:[background:none] tw:[&_button]:text-muted",
  "tw:[&_button]:text-[.8rem] tw:[&_button]:cursor-pointer tw:[&_button:hover]:text-accent",
  "tw:[&_button+button]:border-l tw:[&_button+button]:border-l-line-2",
  "tw:[&_button[aria-pressed=true]]:bg-accent-soft tw:[&_button[aria-pressed=true]]:text-accent-deep",
  "tw:[&_button[aria-pressed=true]]:font-semibold",
].join(" ");
