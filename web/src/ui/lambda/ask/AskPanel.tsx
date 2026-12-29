/**
 * The chat beside the code: a quiet panel, its earlier questions folded to a line and its answers to what matters, as
 * wide as its left edge is dragged. A point or a line an answer names lights its line in the code.
 */

import type { CodeLines } from "../../../lib/codeAsk";
import { clampChatWidth, DEFAULT_WIDTH } from "../../../lib/codeChat";
import { codeChat, setCodeChat } from "../../../state";
import { PanelEdge } from "../../agent/PanelEdge";
import { NARROW_ANSWERS } from "../../agent/parts";
import { AskBox } from "./AskBox";
import { ChatTools, chatStyle } from "./ChatTools";
import { Thread } from "./Thread";
import type { CodeAsk } from "./useCodeAsk";

const PANEL = [
  "aa-ask-panel tw:relative tw:flex tw:flex-col tw:flex-none tw:min-h-0 tw:max-w-[60vw] tw:border-l tw:border-line",
  "tw:bg-paper tw:motion-safe:[animation:aa-notice-in_.2s_ease-out]",
].join(" ");
const HEAD = [
  "tw:flex tw:flex-none tw:items-center tw:gap-1.5 tw:h-[35px] tw:pr-2 tw:pl-3.5 tw:border-b tw:border-line",
].join(" ");
const ABOUT = [
  "aa-ask-about tw:min-w-0 tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap tw:text-muted tw:text-[.78rem]",
].join(" ");
const BODY = [
  "aa-ask-panel-body tw:flex-1 tw:min-h-0 tw:overflow-y-auto tw:[scrollbar-width:thin]",
  NARROW_ANSWERS,
].join(" ");

export interface ChatProps {
  ask: CodeAsk;
  name: string;
  file: string;
  /** The file's text, '' while it's read. */
  source: string;
  onGo: (lines: CodeLines) => void;
  onUnselect: () => void;
}

export function AskPanel({ ask, name, file, source, onGo, onUnselect }: ChatProps) {
  const { width } = codeChat.value;
  return (
    <aside class={PANEL} style={{ ...chatStyle(), width: `${width ?? DEFAULT_WIDTH}px` }} aria-label="Ask the agent">
      <PanelEdge
        label="Drag to resize the chat"
        width={width}
        clamp={clampChatWidth}
        onWidth={(to) => setCodeChat({ width: to })}
      />
      <header class={HEAD}>
        <strong class="tw:font-semibold tw:text-[.86rem]">Ask</strong>
        <span class={ABOUT} title={`This chat is about ${name}`}>
          {name}
        </span>
        <ChatTools ask={ask} />
      </header>
      <div class={BODY}>
        <Thread ask={ask} file={file} fileLines={source.split("\n").length} onGo={onGo} />
      </div>
      <div class="tw:flex-none tw:pt-2.5 tw:px-3 tw:pb-3 tw:border-t tw:border-line">
        <AskBox ask={ask} name={name} file={file} onDrop={onUnselect} />
      </div>
    </aside>
  );
}
