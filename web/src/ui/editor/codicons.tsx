/**
 * VS Code's own icons (codicons, from react-icons) for the code editor's frame, which people know from there, and the
 * looks its parts share: a button that's only its icon, and a title of its side.
 */

import type { IconBaseProps, IconType } from "react-icons";

const CODICON_SIZE = 16;

/** A codicon in the text's colour, hidden from screen readers: its button carries the words. */
export function Codicon({ of: Drawing, size = CODICON_SIZE }: { of: IconType; size?: number }) {
  return <Drawing size={size} class="tw:block tw:flex-none" aria-hidden="true" />;
}

/** The lines of a text file, which codicons has no drawing of. */
export function TextLines({ size = CODICON_SIZE }: IconBaseProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" stroke="currentColor" fill="none" aria-hidden="true">
      <path d="M3 4.5h10M3 7.5h7M3 10.5h10M3 13h5" />
    </svg>
  );
}

/** A tool of the editor's bars: 22 pixels, a soft square behind it while it's pointed at or on. */
export const TOOL = [
  "tw:inline-grid tw:flex-none tw:place-items-center tw:w-5.5 tw:h-5.5 tw:p-0 tw:border-0 tw:rounded-[5px]",
  "tw:[background:none] tw:text-ink tw:cursor-pointer tw:hover:bg-[color-mix(in_srgb,var(--ink)_11%,transparent)]",
  "tw:aria-expanded:bg-[color-mix(in_srgb,var(--ink)_11%,transparent)]",
  "tw:aria-pressed:bg-accent-soft tw:disabled:opacity-40 tw:disabled:cursor-default",
].join(" ");
