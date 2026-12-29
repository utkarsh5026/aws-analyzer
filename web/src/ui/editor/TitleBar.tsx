/**
 * The code editor's title bar, laid out as VS Code's: whose file is in front at the left, the box that finds files,
 * lines and commands in the middle, and at the right asking the agent, folding the side and closing.
 */

import { VscClose, VscLayoutSidebarLeft, VscLayoutSidebarLeftOff, VscLinkExternal, VscSearch } from "react-icons/vsc";
import { functionLabel } from "../../lib/codeWorkspace";
import { KIND_WORDS, thingKind, thingPage } from "../../lib/editorThings";
import { openInNewTab } from "../../state";
import { AgentMark } from "../agent/parts";
import type { Pane } from "../lambda/useEditorPanes";
import { Codicon, TOOL } from "./codicons";

const BAR = [
  "aa-ce-head tw:grid tw:grid-cols-[minmax(0,1fr)_minmax(200px,560px)_minmax(0,1fr)] tw:items-center tw:gap-3",
  "tw:h-[35px] tw:px-2.5 tw:border-b tw:border-b-line tw:bg-paper tw:[font:13px_var(--sans)]",
].join(" ");
const WHO = "aa-ce-who tw:flex tw:items-center tw:gap-2 tw:min-w-0 tw:whitespace-nowrap";
const WHO_NAME = [
  "tw:inline-flex tw:items-center tw:gap-1 tw:min-w-0 tw:text-ink tw:no-underline tw:hover:underline",
  "tw:[&_span]:overflow-hidden tw:[&_span]:text-ellipsis",
].join(" ");
const COMMAND_CENTER = [
  "aa-ce-goto tw:flex tw:items-center tw:justify-center tw:gap-1.5 tw:h-5.5 tw:min-w-0 tw:px-2 tw:border",
  "tw:border-line-2 tw:rounded-md tw:text-muted tw:[font:12px_var(--sans)] tw:whitespace-nowrap tw:cursor-pointer",
  "tw:bg-surface tw:hover:text-ink tw:hover:bg-paper-2",
].join(" ");
const TOOLS = "aa-ce-tools tw:flex tw:items-center tw:justify-end tw:gap-1";
const ASK = [
  "tw:inline-flex tw:items-center tw:gap-1 tw:h-5.5 tw:px-1.5 tw:border-0 tw:rounded-[5px] tw:[background:none]",
  "tw:text-ink tw:[font:12px_var(--sans)] tw:cursor-pointer tw:hover:bg-paper-2 tw:aria-pressed:bg-accent-soft",
].join(" ");

/** Whose code is in front: on the editor's own page, its name opens the thing's page in another tab. */
function Whose({ pane, isLinked }: { pane: Pane; isLinked: boolean }) {
  const about = pane.page?.function;
  if (!pane.of) return <span class={WHO}>Code editor</span>;
  const target = thingPage(pane.of, pane.file);
  const { icon } = KIND_WORDS[thingKind(pane.of)];
  const name = <span title={pane.of}>{functionLabel(pane.of)}</span>;
  return (
    <span class={WHO}>
      <img src={`static/icons/${icon}.svg`} alt="" width={16} height={16} />
      {isLinked ? (
        <a
          class={WHO_NAME}
          href={target}
          title="Open its own page in another tab"
          onClick={(event) => {
            if (event.ctrlKey || event.metaKey || event.shiftKey) return;
            event.preventDefault();
            openInNewTab(target);
          }}
        >
          {name}
          <Codicon of={VscLinkExternal} size={13} />
        </a>
      ) : (
        <span class={WHO_NAME}>{name}</span>
      )}
      <span class="tw:text-muted tw:text-[12px]">{about?.runtime ?? about?.package_type}</span>
    </span>
  );
}

interface TitleBarProps {
  pane: Pane;
  /** Whether it's the editor's own page, whose names link to their pages. */
  isOwnTab: boolean;
  isSideOpen: boolean;
  /** Whether the agent is open on the code; null when it can't be asked about it. */
  isAsking: boolean | null;
  onGoTo: () => void;
  onSide: () => void;
  onAsk: () => void;
  onClose: () => void;
}

export function TitleBar(props: TitleBarProps) {
  const { pane, isOwnTab, isSideOpen, isAsking, onGoTo, onSide, onAsk, onClose } = props;
  return (
    <header class={BAR}>
      <Whose pane={pane} isLinked={isOwnTab} />
      <button type="button" class={COMMAND_CENTER} title="Go to a file or line (Ctrl P)" onClick={onGoTo}>
        <Codicon of={VscSearch} size={13} />
        Go to file or line
      </button>
      <span class={TOOLS}>
        {isAsking === null ? null : (
          <button type="button" class={ASK} aria-pressed={isAsking} title="Ask the agent (Ctrl I)" onClick={onAsk}>
            <AgentMark size={16} />
            Ask
          </button>
        )}
        <button
          type="button"
          class={TOOL}
          aria-label="Side bar"
          title={`${isSideOpen ? "Hide" : "Show"} the side bar (Ctrl B)`}
          onClick={onSide}
        >
          <Codicon of={isSideOpen ? VscLayoutSidebarLeft : VscLayoutSidebarLeftOff} />
        </button>
        {isOwnTab ? null : (
          <button type="button" class={TOOL} aria-label="Close" title="Close the editor (Esc)" onClick={onClose}>
            <Codicon of={VscClose} />
          </button>
        )}
      </span>
    </header>
  );
}
