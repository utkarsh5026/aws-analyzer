/**
 * The code editor's status bar, as VS Code's: at the left that nothing can be changed and the lines worth a look
 * (a click lists them), at the right where the cursor is (a click goes to a line), how long the file is and its language.
 */

import { VscCloud, VscError, VscLock, VscWarning } from "react-icons/vsc";
import type { LineMark } from "../../api/code";
import { markCounts } from "../../lib/codeEditor";
import { fileLook } from "../../lib/codeFiles";
import type { Cursor } from "../lambda/CodeParts";
import { Codicon } from "./codicons";

const BAR = [
  "aa-cm-status tw:flex tw:items-stretch tw:h-5.5 tw:m-0 tw:border-t tw:border-t-line tw:bg-paper tw:text-ink",
  "tw:overflow-hidden tw:whitespace-nowrap tw:[font:12px_var(--sans)]",
].join(" ");
const ITEM = [
  "tw:inline-flex tw:items-center tw:gap-1 tw:px-2 tw:border-0 tw:[background:none] tw:text-ink tw:[font:inherit]",
  "tw:[button&]:cursor-pointer tw:[button&]:hover:bg-[color-mix(in_srgb,var(--ink)_11%,transparent)]",
].join(" ");
const READ_ONLY = ["tw:inline-flex tw:flex-none tw:items-center tw:gap-1 tw:px-2.5 tw:bg-accent tw:text-surface"].join(
  " ",
);
const HINT = "aa-cm-status-more tw:min-w-0 tw:self-center tw:px-2 tw:text-muted tw:overflow-hidden tw:text-ellipsis";
const SMALL = 14;

interface EditorStatusProps {
  file: string;
  cursor: Cursor;
  lines: number;
  marks: LineMark[];
  /** How many of its lines failed lately. */
  failing: number;
  hint: string;
  onMarks: () => void;
  onLine: () => void;
}

function counted(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

export function EditorStatus({ file, cursor, lines, marks, failing, hint, onMarks, onLine }: EditorStatusProps) {
  const counts = markCounts(marks);
  const toLook = counts.warn + counts.info;
  const says = [
    counted(failing, "line that failed", "lines that failed"),
    counted(toLook, "line worth a look", "lines worth a look"),
    counted(counts.aws, "AWS call", "AWS calls"),
  ].join(", ");
  return (
    <footer class={BAR}>
      <span class={READ_ONLY} title="The code as it's deployed: nothing here can change it">
        <Codicon of={VscLock} size={SMALL} />
        Read-only
      </span>
      {file ? (
        <button type="button" class={ITEM} aria-label={says} title={says} onClick={onMarks}>
          <Codicon of={VscError} size={SMALL} />
          {failing}
          <Codicon of={VscWarning} size={SMALL} />
          {toLook}
          <Codicon of={VscCloud} size={SMALL} />
          {counts.aws}
        </button>
      ) : null}
      <span class={HINT}>{hint}</span>
      {file ? (
        <span class="tw:flex tw:flex-none tw:ml-auto">
          <button type="button" class={ITEM} title="Go to a line" onClick={onLine}>
            {`Ln ${cursor.line}, Col ${cursor.column}`}
          </button>
          <span class={ITEM}>{counted(lines, "line", "lines")}</span>
          <span class={ITEM}>{fileLook(file).label}</span>
        </span>
      ) : null}
    </footer>
  );
}
