/**
 * The look of a tab that lists why something failed (an API's Errors, a state machine's Failures): a cause as a line
 * to pick with its rank and whether it's recent, and the box naming the Lambda run behind the newest failure.
 */

export const CAUSE = [
  "tw:grid tw:gap-2.5 tw:items-center tw:w-full",
  "tw:py-2.5 tw:px-3 tw:rounded-[10px] tw:border tw:border-transparent tw:bg-transparent tw:text-left tw:text-ink",
  "tw:[font:inherit] tw:cursor-pointer tw:hover:bg-paper tw:[&+&]:mt-1 tw:[&.aa-on]:bg-accent-soft",
  "tw:[&.aa-on]:[border-color:color-mix(in_srgb,var(--accent)_30%,transparent)]",
].join(" ");
export const RANK = [
  "tw:w-[22px] tw:h-[22px] tw:rounded-full tw:grid tw:place-items-center tw:text-[.74rem] tw:font-semibold",
  "tw:bg-paper-2 tw:text-muted tw:[&.aa-live]:bg-bad-soft tw:[&.aa-live]:text-bad",
].join(" ");
export const STATE = [
  "tw:inline-block tw:ml-1.5 tw:px-1.5 tw:rounded-full tw:text-[.7rem] tw:font-semibold tw:align-[1px]",
  "tw:bg-paper-2 tw:text-muted tw:[&.aa-live]:bg-bad-soft tw:[&.aa-live]:text-bad",
].join(" ");
export const RUN = [
  "tw:grid tw:grid-cols-[auto_minmax(0,1fr)_auto] tw:gap-3 tw:items-center tw:mt-3.5 tw:p-3",
  "tw:rounded-[10px] tw:bg-paper tw:border tw:border-line",
].join(" ");
export const LAMBDA = [
  "tw:w-[34px] tw:h-[34px] tw:rounded-lg tw:grid tw:place-items-center tw:font-semibold",
  "tw:[background:color-mix(in_srgb,var(--accent)_14%,var(--surface))] tw:text-accent-deep",
].join(" ");
