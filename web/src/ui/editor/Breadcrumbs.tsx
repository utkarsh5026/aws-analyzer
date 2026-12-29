/**
 * The line over a file in the code editor, as VS Code's breadcrumbs: its folders, its name with its icon, and what the
 * cursor's line is inside, each a click to its line.
 */

import { VscChevronRight } from "react-icons/vsc";
import type { PathStep } from "../../code/outline";
import { Codicon } from "./codicons";
import { LanguageIcon } from "./LanguageIcon";

const PATH = [
  "aa-code-path tw:flex tw:items-center tw:gap-0.5 tw:h-5.5 tw:px-3.5 tw:bg-surface tw:overflow-hidden",
  "tw:whitespace-nowrap tw:text-muted tw:[font:13px_var(--sans)] tw:[&_button]:inline-flex tw:[&_button]:gap-1",
  "tw:[&_button]:items-center tw:[&_button]:p-0 tw:[&_button]:border-0 tw:[&_button]:[background:none]",
  "tw:[&_button]:text-muted tw:[&_button]:[font:inherit] tw:[&_button]:cursor-pointer tw:[&_button:hover]:text-ink",
].join(" ");

interface BreadcrumbsProps {
  file: string;
  steps: PathStep[];
  onLine: (line: number) => void;
}

export function Breadcrumbs({ file, steps, onLine }: BreadcrumbsProps) {
  const folders = file.split("/");
  const name = folders.pop() ?? file;
  return (
    <nav class={PATH} aria-label="Where this line is">
      {folders.map((folder, depth) => (
        <span key={folders.slice(0, depth + 1).join("/")} class="tw:inline-flex tw:items-center tw:gap-0.5">
          {folder}
          <Codicon of={VscChevronRight} />
        </span>
      ))}
      <button type="button" onClick={() => onLine(1)}>
        <LanguageIcon path={file} />
        {name}
      </button>
      {steps.map((step) => (
        <span key={step.line} class="tw:inline-flex tw:items-center tw:gap-0.5">
          <Codicon of={VscChevronRight} />
          <button type="button" onClick={() => onLine(step.line)}>
            {step.label}
          </button>
        </span>
      ))}
    </nav>
  );
}
