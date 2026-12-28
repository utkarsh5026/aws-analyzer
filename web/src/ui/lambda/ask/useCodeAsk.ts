/**
 * Asking the agent about code, held once for the whole editor: the lines selected, the card open under some lines, the
 * side panel, the suggested change drawn in the code and the lines an answer points at. The conversation is the
 * function's newest session, the one its page's Ask drawer shows, so an answer is there, in the panel and in the card
 * alike. The agent isn't loaded until there's a session to show or something is asked.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "preact/hooks";
import { sessions } from "../../../agentSessions";
import type { CodeChange } from "../../../api/agent";
import type { PageFile } from "../../../api/code";
import { aboutThing } from "../../../lib/agentSessions";
import { type PageFocus, pageFocus } from "../../../lib/askFocus";
import { type CodeLines, focusOnCode, isSameLines } from "../../../lib/codeAsk";
import { type MentionedFile, mentionsIn } from "../../../lib/mentions";
import { LAMBDA } from "../../../lib/pages";
import { currentRoute } from "../../../state";
import { askedOf, useSessionAbout } from "../../agent/AskDrawer";
import { type Conversation, useConversation } from "../../agent/useConversation";

/** A question to ask as the editor opens: one asked from the Code tab, or '' to open the card and let it be typed. */
interface Pending {
  lines: CodeLines;
  question: string;
}

let pending: Pending | null = null;

/** Has the editor the page opens next ask about these lines. */
export function askWhenOpened(lines: CodeLines, question: string): void {
  pending = { lines, question };
}

function takePending(): Pending | null {
  const taken = pending;
  pending = null;
  return taken;
}

export interface CodeAsk {
  conversation: Conversation;
  session: string;
  /** Whether a question can be asked now: there's a model, and nothing is being answered. */
  canAsk: boolean;
  hasModel: boolean;
  /** Starts a new session about the function. */
  startAgain: () => void;
  /** The lines selected in the code; null for none. */
  selected: CodeLines | null;
  select: (lines: CodeLines | null) => void;
  /** The lines whose card is open under them. */
  card: CodeLines | null;
  /** Whether the open card is for a new question though its lines have an answer. */
  isNew: boolean;
  open: (lines: CodeLines, isNew: boolean) => void;
  close: () => void;
  isPanelOpen: boolean;
  showPanel: (isOpen: boolean) => void;
  /** What the question being answered was asked about. */
  askedAbout: CodeLines | null;
  /** The files it names with @. */
  askedWith: MentionedFile[];
  /** The package's files, which a question can name with @. */
  files: PageFile[];
  ask: (question: string, lines: CodeLines | null) => void;
  change: CodeChange | null;
  showChange: (change: CodeChange | null) => void;
  cited: CodeLines | null;
  cite: (lines: CodeLines | null) => void;
}

function useFocus(name: string): PageFocus {
  const route = currentRoute();
  return useMemo(() => {
    const shown = pageFocus(route);
    return shown ?? { service: LAMBDA, kind: "code", region: "", parts: [], target: name, title: name };
  }, [name, JSON.stringify(route)]);
}

export function useCodeAsk(name: string, file: string, files: PageFile[]): CodeAsk {
  const focus = useFocus(name);
  const about = aboutThing(LAMBDA, name);
  const [session, setSession] = useSessionAbout(about);
  const [isWanted, setWanted] = useState(false);
  const isKnown = sessions.value !== null;
  const conversation = useConversation(
    session,
    about,
    (line) => setSession(line.id),
    isKnown && (isWanted || session !== ""),
  );
  const [selected, setSelected] = useState<CodeLines | null>(null);
  const [card, setCard] = useState<CodeLines | null>(null);
  const [isNew, setNew] = useState(false);
  const [isPanelOpen, setPanelOpen] = useState(false);
  const [askedAbout, setAskedAbout] = useState<CodeLines | null>(null);
  const [askedWith, setAskedWith] = useState<MentionedFile[]>([]);
  const [change, setChange] = useState<CodeChange | null>(null);
  const [cited, setCited] = useState<CodeLines | null>(null);
  const waiting = useRef<Pending | null>(null);

  const hasModel = Boolean(conversation.setup?.model.ready);
  const canAsk = hasModel && !conversation.asking && !conversation.isOpening;

  const open = useCallback((lines: CodeLines, isAsking: boolean) => {
    setWanted(true);
    setCard(lines);
    setNew(isAsking);
    setChange(null);
    setCited(null);
  }, []);
  const showPanel = useCallback((isOpen: boolean) => {
    if (isOpen) {
      setWanted(true);
      setCard(null);
    }
    setPanelOpen(isOpen);
    setCited(null);
  }, []);
  const ask = (question: string, lines: CodeLines | null) => {
    setWanted(true);
    setChange(null);
    if (lines && !isPanelOpen) open(lines, false);
    if (!canAsk) {
      if (lines && !conversation.asking) waiting.current = { lines, question };
      return;
    }
    const mentions = mentionsIn(question, files);
    setAskedAbout(lines);
    setAskedWith(mentions);
    const asked = askedOf(focusOnCode(focus, file, lines, mentions));
    void conversation.ask(question, { service: LAMBDA, target: name }, asked);
  };
  const select = useCallback((lines: CodeLines | null) => {
    setSelected((now) => (isSameLines(now, lines) ? now : lines));
    if (lines) setCard((now) => (now && !isSameLines(now, lines) ? null : now));
  }, []);

  useEffect(() => {
    const asked = takePending();
    if (!asked) return;
    if (asked.question) ask(asked.question, asked.lines);
    else open(asked.lines, true);
  }, []);
  useEffect(() => {
    const asked = waiting.current;
    if (!canAsk || !asked) return;
    waiting.current = null;
    ask(asked.question, asked.lines);
  }, [canAsk]);

  return {
    conversation,
    session,
    canAsk,
    hasModel,
    startAgain: () => setSession(""),
    selected,
    select,
    card,
    isNew,
    open,
    close: () => {
      setCard(null);
      setCited(null);
    },
    isPanelOpen,
    showPanel,
    askedAbout,
    askedWith,
    files,
    ask,
    change,
    showChange: setChange,
    cited,
    cite: setCited,
  };
}
