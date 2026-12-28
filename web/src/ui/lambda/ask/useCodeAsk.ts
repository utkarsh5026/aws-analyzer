/**
 * Asking the agent about code, held once for the whole editor: the lines selected, where the chat is (beside the code,
 * a tab, or written into the code: lib/codeChat.ts) and whether it's open, the question shown, the suggested change
 * drawn in the code and the lines an answer points at. The conversation is the function's newest session, the one its
 * page's Ask drawer shows, so moving the chat never starts another. The agent isn't loaded until there's a session to
 * show or something is asked.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "preact/hooks";
import { sessions } from "../../../agentSessions";
import type { AgentTurn, CodeChange } from "../../../api/agent";
import type { PageFile } from "../../../api/code";
import { turnKey } from "../../../lib/agent";
import { aboutThing } from "../../../lib/agentSessions";
import { type PageFocus, pageFocus } from "../../../lib/askFocus";
import { type CodeLines, focusOnCode, isSameLines, linesOfTurn, placeOf } from "../../../lib/codeAsk";
import type { ChatPlace } from "../../../lib/codeChat";
import { type MentionedFile, mentionsIn } from "../../../lib/mentions";
import { CODE_TAB, FUNCTION_KIND, LAMBDA } from "../../../lib/pages";
import type { Route } from "../../../lib/route";
import { codeChat, currentRoute, setCodeChat } from "../../../state";
import { askedOf, useSessionAbout } from "../../agent/AskDrawer";
import { type Conversation, useConversation } from "../../agent/useConversation";

/** A question to ask as the editor opens: one asked from the Code tab, or '' to open the chat and let it be typed. */
interface Pending {
  lines: CodeLines | null;
  question: string;
}

const NEWEST = "";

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
  place: ChatPlace;
  /** Moves the open chat, with the same question shown. */
  moveTo: (place: ChatPlace) => void;
  isOpen: boolean;
  /** Opens the chat to type in, about `lines` (null: about what it was about). */
  open: (lines: CodeLines | null) => void;
  close: () => void;
  toggle: () => void;
  /** Counts the times the box should take the typing. */
  focusTimes: number;
  /** The lines a new question is being written about, before it's asked. */
  draft: CodeLines | null;
  /** The answer shown in full; null while the newest question is still being asked or answered. */
  shown: AgentTurn | null;
  show: (turn: AgentTurn) => void;
  /** The lines the chat is on: the draft's, or the shown question's. */
  shownLines: CodeLines | null;
  /** The lines the next question goes with. */
  lines: CodeLines | null;
  /** Leaves them out of it. */
  dropLines: () => void;
  /** What the question being answered was asked about. */
  askedAbout: CodeLines | null;
  /** The files it names with @. */
  askedWith: MentionedFile[];
  /** The package's files, which a question can name with @. */
  files: PageFile[];
  ask: (question: string, lines: CodeLines | null) => void;
  change: CodeChange | null;
  showChange: (change: CodeChange | null) => void;
  /** The lines pointed at in an answer, lit while they are. */
  cited: CodeLines | null;
  cite: (lines: CodeLines | null) => void;
  /** The lines of the point that's open, lit until another is. */
  lit: CodeLines | null;
  light: (lines: CodeLines | null) => void;
}

/** The page as if it were on `name`'s code, whichever page the editor is on. */
function routeOn(name: string): Route {
  const route = currentRoute();
  const { symbol, symbolfn, ...args } = route.args;
  const isSymbolHere = symbol && (symbolfn || route.name) === name;
  const shown = isSymbolHere ? { ...args, symbol } : args;
  return { service: LAMBDA, command: `@${FUNCTION_KIND}`, name, args: { ...shown, tab: CODE_TAB } };
}

function useFocus(name: string): PageFocus {
  const route = routeOn(name);
  return useMemo(() => {
    const shown = pageFocus(route);
    return shown ?? { service: LAMBDA, kind: "code", region: "", parts: [], target: name, title: name };
  }, [name, JSON.stringify(route)]);
}

/** The lines selected, and whether the ones the next question would go with were left out of it. */
function useSelected() {
  const [selected, setSelected] = useState<CodeLines | null>(null);
  const [isDropped, setDropped] = useState(false);
  const select = useCallback((lines: CodeLines | null) => {
    setSelected((now) => (isSameLines(now, lines) ? now : lines));
    if (lines) setDropped(false);
  }, []);
  return { selected, select, isDropped, setDropped };
}

/** What an answer lights in the code, and the change it draws there. */
function useMarked() {
  const [change, showChange] = useState<CodeChange | null>(null);
  const [cited, cite] = useState<CodeLines | null>(null);
  const [lit, light] = useState<CodeLines | null>(null);
  const clear = useCallback(() => {
    showChange(null);
    cite(null);
    light(null);
  }, []);
  return { change, showChange, cited, cite, lit, light, clear };
}

interface CodeAskSetup {
  /** The function asked about, the file of it that's open, and its package's files. */
  name: string;
  file: string;
  files: PageFile[];
  /** The cursor's line, for a chat with nothing else to be on. */
  here: CodeLines;
  /** Whether anything can be asked here: false leaves the agent and its session alone. */
  isUsed: boolean;
  /** Whether the chat is open, which the editor holds so it stays open from one function to the next. */
  isOpen: boolean;
  setOpen: (isOpen: boolean) => void;
}

/** The asking about one function's code in the editor. */
export function useCodeAsk({ name, file, files, here, isUsed, isOpen, setOpen }: CodeAskSetup): CodeAsk {
  const focus = useFocus(name);
  const about = aboutThing(LAMBDA, name);
  const [session, setSession] = useSessionAbout(about);
  const [isWanted, setWanted] = useState(false);
  const isKnown = sessions.value !== null;
  const conversation = useConversation(
    session,
    about,
    (line) => setSession(line.id),
    isKnown && isUsed && (isWanted || isOpen || session !== ""),
  );
  const { asking, turns, unanswered } = conversation;
  const { selected, select, isDropped, setDropped } = useSelected();
  const { clear, ...marked } = useMarked();
  const [draft, setDraft] = useState<CodeLines | null>(null);
  const [current, setCurrent] = useState(NEWEST);
  const [focusTimes, setFocusTimes] = useState(0);
  const [askedAbout, setAskedAbout] = useState<CodeLines | null>(null);
  const [askedWith, setAskedWith] = useState<MentionedFile[]>([]);
  const waiting = useRef<Pending | null>(null);
  const { place } = codeChat.value;

  const hasModel = Boolean(conversation.setup?.model.ready);
  const canAsk = hasModel && !asking && !conversation.isOpening;
  const picked = turns.find((turn) => turnKey(turn) === current);
  const shown = picked ?? (asking || unanswered ? null : (turns.at(-1) ?? null));
  const turnLines = shown ? linesOfTurn(shown) : asking || unanswered ? askedAbout : null;
  const shownLines = draft ?? turnLines;

  const open = (lines: CodeLines | null) => {
    setWanted(true);
    setOpen(true);
    if (lines) {
      setDraft(isSameLines(lines, turnLines) ? null : lines);
      setDropped(false);
      clear();
    } else if (place === "code" && !shownLines && !turns.length) {
      setDraft(selected ?? here);
    }
    setFocusTimes((times) => times + 1);
  };
  const close = () => {
    setOpen(false);
    setDraft(null);
    clear();
  };
  const show = (turn: AgentTurn) => {
    setOpen(true);
    setDraft(null);
    setDropped(false);
    setCurrent(turnKey(turn));
    clear();
  };
  const moveTo = (to: ChatPlace) => {
    setCodeChat({ place: to });
    marked.cite(null);
    marked.light(null);
    if (to === "code" && !shownLines && !turns.length) setDraft(selected ?? here);
  };
  const ask = (question: string, lines: CodeLines | null) => {
    setWanted(true);
    setOpen(true);
    if (!canAsk) {
      if (!asking) waiting.current = { lines, question };
      setDraft(lines);
      return;
    }
    clear();
    setDraft(null);
    setCurrent(NEWEST);
    const mentions = mentionsIn(question, files);
    setAskedAbout(lines);
    setAskedWith(mentions);
    const asked = askedOf(focusOnCode(focus, file, lines, mentions));
    void conversation.ask(question, { service: LAMBDA, target: name }, asked);
  };

  useEffect(() => {
    if (!isUsed) return;
    const asked = takePending();
    if (!asked) return;
    if (asked.question) ask(asked.question, asked.lines);
    else open(asked.lines);
  }, []);
  useEffect(() => {
    const asked = waiting.current;
    if (!canAsk || !asked) return;
    waiting.current = null;
    ask(asked.question, asked.lines);
  }, [canAsk]);
  useEffect(() => setCurrent(NEWEST), [session]);
  useEffect(() => {
    waiting.current = null;
    setDraft(null);
    setAskedAbout(null);
    setAskedWith([]);
    clear();
  }, [name]);
  useEffect(() => marked.light(null), [current, turns.length, shownLines && placeOf(shownLines)]);

  return {
    ...marked,
    conversation,
    session,
    canAsk,
    hasModel,
    startAgain: () => {
      setSession("");
      setDraft(place === "code" ? (shownLines ?? selected ?? here) : null);
      clear();
    },
    selected,
    select,
    place,
    moveTo,
    isOpen,
    open,
    close,
    toggle: () => (isOpen ? close() : open(null)),
    focusTimes,
    draft,
    shown: draft ? null : shown,
    show,
    shownLines,
    lines: isDropped ? null : (selected ?? shownLines),
    dropLines: () => setDropped(true),
    askedAbout,
    askedWith,
    files,
    ask,
  };
}
