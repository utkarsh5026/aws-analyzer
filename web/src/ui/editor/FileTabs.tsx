/**
 * The row over a pane of the code editor, as VS Code's: a tab per file with its language's icon, the one in front on
 * the code's own ground under a line in the accent, each closed by its ✕ or the middle button; then, at the end, what
 * can be done with the file in front.
 */

import type { ComponentChildren } from "preact";
import { useLayoutEffect, useRef } from "preact/hooks";
import { VscCheck, VscClose, VscCopy, VscEllipsis, VscSplitHorizontal } from "react-icons/vsc";
import { useCopied } from "../../blocks/actions";
import { functionLabel, readTab } from "../../lib/codeWorkspace";
import { Codicon, TOOL } from "./codicons";
import { FormatButton, type Formatting } from "./FormattedFile";
import { LanguageIcon } from "./LanguageIcon";

const ROW = "tw:flex tw:min-w-0 tw:h-[35px] tw:bg-paper tw:[box-shadow:inset_0_-1px_0_var(--line)]";
const TABS =
  "aa-ce-tabs tw:flex tw:flex-1 tw:min-w-0 tw:overflow-x-auto tw:[scrollbar-width:none] tw:[mask-image:linear-gradient(to_left,transparent,#000_14px)]";
export const TAB = [
  "aa-ce-tab tw:group tw:inline-flex tw:flex-none tw:items-center tw:h-[35px] tw:pr-1.5 tw:border-r tw:border-r-line",
  "tw:text-muted tw:[font:13px_var(--sans)] tw:hover:text-ink tw:[&.aa-on]:text-ink tw:[&.aa-on]:bg-surface",
  "tw:[&.aa-on]:[box-shadow:inset_0_1px_0_var(--accent)] tw:[.aa-ce-away_&.aa-on]:[box-shadow:none]",
].join(" ");
const TAB_LINK = [
  "tw:inline-flex tw:items-center tw:gap-1.5 tw:h-full tw:pl-2.5 tw:pr-1.5 tw:[color:inherit] tw:no-underline",
  "tw:whitespace-nowrap",
].join(" ");
const TAB_CLOSE = [
  "tw:opacity-0 tw:group-hover:opacity-100 tw:group-[.aa-on]:opacity-100 tw:focus-visible:opacity-100",
].join(" ");
const TAB_OF = "aa-ce-tab-of tw:text-muted tw:text-[12px]";
const ACTIONS = "aa-ce-actions tw:flex tw:flex-none tw:items-center tw:gap-0.5 tw:px-2";
const MIDDLE_BUTTON = 1;

export function baseName(path: string): string {
  return path.split("/").pop() ?? path;
}

interface FileTabProps {
  /** lib/codeWorkspace.ts's key of the file. */
  tab: string;
  /** Whether several things are open, so a tab says whose file it is. */
  isNamed: boolean;
  isOn: boolean;
  isWarned?: boolean;
  href: string;
  /** What its ✕ says after "Close <file>": ' beside' for the pane beside. */
  where?: string;
  onShow?: () => void;
  /** Closes it; null for the only one of the editor's own page. */
  onClose: (() => void) | null;
}

export function FileTab({ tab, isNamed, isOn, isWarned, href, where = "", onShow, onClose }: FileTabProps) {
  const { of, file } = readTab(tab);
  const label = isNamed ? `${baseName(file)} of ${functionLabel(of)}` : baseName(file);
  const box = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    if (isOn) box.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [isOn]);
  return (
    <span
      ref={box}
      class={`${TAB}${isOn ? " aa-on" : ""}`}
      onAuxClick={(event) => {
        if (event.button !== MIDDLE_BUTTON) return;
        event.preventDefault();
        onClose?.();
      }}
    >
      <a
        class={TAB_LINK}
        role="tab"
        aria-selected={isOn}
        href={href}
        title={isNamed ? `${functionLabel(of)}: ${file}` : file}
        onClick={onShow}
      >
        <LanguageIcon path={file} />
        <span class={isWarned ? "aa-code-warned tw:text-warn" : ""}>{baseName(file)}</span>
        {isNamed ? <span class={TAB_OF}>{functionLabel(of)}</span> : null}
      </a>
      {onClose ? (
        <button
          type="button"
          class={`${TOOL} ${TAB_CLOSE}`}
          aria-label={`Close ${label}${where}`}
          title="Close"
          onClick={onClose}
        >
          <Codicon of={VscClose} />
        </button>
      ) : null}
    </span>
  );
}

function CopyFile({ text }: { text: string }) {
  const [isCopied, copy] = useCopied();
  const words = isCopied ? "Copied" : "Copy file";
  return (
    <button type="button" class={TOOL} aria-label={words} title={words} onClick={() => copy(text)}>
      <Codicon of={isCopied ? VscCheck : VscCopy} />
    </button>
  );
}

interface FileActionsProps {
  file: string;
  /** The file's text as it's shown, '' while there's none. */
  text: string;
  formatting: Formatting;
  /** Opens the file beside; null when it's there already. */
  onSplit: (() => void) | null;
  /** Opens the list of everything the editor does. */
  onMore: () => void;
}

/** What can be done with the file in front of a pane. */
export function FileActions({ file, text, formatting, onSplit, onMore }: FileActionsProps) {
  return (
    <span class={ACTIONS}>
      <FormatButton formatting={formatting} class={TOOL} iconOnly />
      {text ? <CopyFile text={text} /> : null}
      {onSplit && file ? (
        <button
          type="button"
          class={TOOL}
          aria-label={`Open ${baseName(file)} beside`}
          title="Split: open it beside (Ctrl \)"
          onClick={onSplit}
        >
          <Codicon of={VscSplitHorizontal} />
        </button>
      ) : null}
      <button
        type="button"
        class={TOOL}
        aria-label="More"
        title="Find, wrap, size and everything else (Ctrl Shift P)"
        onClick={onMore}
      >
        <Codicon of={VscEllipsis} />
      </button>
    </span>
  );
}

/** The row: `children` are its tabs, `actions` what's at its end. */
export function TabRow({ children, actions }: { children: ComponentChildren; actions?: ComponentChildren }) {
  return (
    <div class={ROW}>
      <div class={TABS} role="tablist" aria-label="Open files">
        {children}
      </div>
      {actions}
    </div>
  );
}
