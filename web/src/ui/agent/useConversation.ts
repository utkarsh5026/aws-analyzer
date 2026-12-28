/**
 * One of the agent's sessions as the Agent page and the Ask drawer both hold it: its answers so far, the question being
 * worked on (followed through its job's events, each step merged into its Work), the work each answer was watched doing
 * (its thoughts between the calls, which an answer doesn't keep), the notes a question left, and what to do with it all:
 * ask (with a command's scope and the page's focus), choose on a big read, stop. With no session, the first question
 * starts one (`onStarted`). A question whose stream is lost is picked back up from the server (`rejoin`) rather than
 * left spinning, and one of a session that was left goes on without the page.
 */

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { putSession, refreshSessions } from "../../agentSessions";
import {
  type AgentModel,
  type AgentSetup,
  type AgentStep,
  type AgentTurn,
  type AskedFocus,
  type AskedSession,
  askSession,
  type CommandScope,
  changePage,
  type OpenedSession,
  type PageChange,
  readSession,
  readSetup,
  resumeSession,
  type SessionLine,
  startSession,
} from "../../api/agent";
import { stopQuestion } from "../../api/chat";
import { type Following, followJobEvents } from "../../api/events";
import { applyStep, startWork, turnKey, type Work, type WorkItem, withTurn } from "../../lib/agent";
import { isCommandText } from "../../lib/agentCommands";
import { useFollowedHere } from "../../notifications";

export interface Asking {
  job: string;
  work: Work;
  startedAt: number;
  /** Whether it waits for its turn, as many sessions as may are at work. */
  isQueued: boolean;
}

export type Choice = "go" | "smaller" | "skip";

/** A question that ended without an answer, and why. */
export interface Unanswered {
  question: string;
  problem: string;
}

/** How many times in a row the page picks a question back up after losing its stream, before it says so. */
export const REJOINS_MOST = 3;
const LOST = "Lost the connection to the server while the agent worked";

export interface Conversation {
  setup: AgentSetup | null;
  /** Why the agent or the session couldn't be opened, '' when it could. */
  problem: string;
  /** Whether the session's answers are still being read. */
  isOpening: boolean;
  /** The model the session answers with, null for a new one. */
  model: AgentModel | null;
  turns: AgentTurn[];
  /** The answers that came while the page was open (their paragraphs come in one after another). */
  fresh: Set<string>;
  asking: Asking | null;
  /** What the page watched each answer doing: its thoughts and calls in order, by turnKey. */
  watched: Map<string, WorkItem[]>;
  unanswered: Unanswered | null;
  notes: string[];
  /** Takes a new setup (the model for new sessions switched). */
  changed: (setup: AgentSetup) => void;
  ask: (question: string, scope?: CommandScope, focus?: AskedFocus) => Promise<void>;
  choose: (choice: Choice) => Promise<void>;
  /** Asks for a change to a page one of the answers made. */
  change: (change: PageChange) => Promise<void>;
  stop: () => void;
}

/** What's drawn of one session; another session starts from EMPTY. */
interface Held {
  model: AgentModel | null;
  turns: AgentTurn[];
  fresh: Set<string>;
  watched: Map<string, WorkItem[]>;
  asking: Asking | null;
  unanswered: Unanswered | null;
  notes: string[];
  problem: string;
  isOpening: boolean;
}

const EMPTY: Held = {
  model: null,
  turns: [],
  fresh: new Set(),
  watched: new Map(),
  asking: null,
  unanswered: null,
  notes: [],
  problem: "",
  isOpening: false,
};

function withAnswer(now: Held, turn: AgentTurn): Held {
  const key = turnKey(turn);
  return {
    ...now,
    turns: withTurn(now.turns, turn),
    fresh: new Set(now.fresh).add(key),
    watched: new Map(now.watched).set(key, now.asking?.work.items ?? []),
  };
}

/** The question at work ended: a warning it left instead of an answer is why there's none. */
function ended(now: Held, isAnswered: boolean, warning: string): Held {
  const question = now.asking?.work.question ?? "";
  const unanswered = !isAnswered && warning && question ? { question, problem: warning } : null;
  return { ...now, asking: null, unanswered };
}

function openedHeld({ model, turns, unanswered, problem }: OpenedSession): Held {
  return { ...EMPTY, model, turns, unanswered: unanswered ? { question: unanswered, problem } : null };
}

/**
 * The session with this ID, '' for a new one, about `about` (lib/agentSessions.ts's aboutThing). `onStarted` hears the
 * session a first question made; the page then passes its ID, and what's drawn stays as it is. Another session is taken
 * up before the browser draws, so nothing typed goes into the box of the one just left. While `isWanted` is false it
 * reads nothing, for a page that only may ask something (the server loads the agent for the first reader).
 */
export function useConversation(
  session: string,
  about: string,
  onStarted: (line: SessionLine) => void,
  isWanted = true,
): Conversation {
  const [setup, setSetup] = useState<AgentSetup | null>(null);
  const [setupProblem, setSetupProblem] = useState("");
  const [held, setHeld] = useState<Held>(EMPTY);
  const [lastJob, setLastJob] = useState("");
  const following = useRef<Following | null>(null);
  const shown = useRef<string | null>(null);
  const rejoins = useRef(0);
  const heldNow = useRef(held);
  heldNow.current = held;
  useFollowedHere(lastJob && `agent|${lastJob}`);

  const unfollow = () => {
    following.current?.close();
    following.current = null;
  };

  /**
   * After the stream of a question was lost: asks the server where things are. A question still running is followed
   * again from where the page got to (its work kept); one that ended meanwhile shows its answer from the session the
   * server holds. Only when the server can't be reached, or the stream keeps getting lost, does it say so.
   */
  const rejoin = async (id: string, job: string) => {
    rejoins.current += 1;
    try {
      if (rejoins.current > REJOINS_MOST) throw new Error("it kept dropping");
      const opened = await readSession(id);
      if (shown.current !== id) return;
      const before = heldNow.current.asking;
      setHeld((now) => ({ ...now, turns: opened.turns }));
      if (!opened.busy) return setHeld((now) => ({ ...openedHeld(opened), watched: now.watched, fresh: now.fresh }));
      const isSame = opened.busy.id === job && before !== null;
      follow(id, opened.busy.id, isSame ? before.work : startWork(opened.busy.arguments.question ?? ""), {
        startedAt: isSame ? before.startedAt : Date.now() - opened.session.seconds * 1000,
        isQueued: opened.session.state === "queued",
      });
    } catch (error) {
      if (shown.current !== id) return;
      const note = `${LOST} (${(error as Error).message}). Its answer shows here once you reload.`;
      setHeld((now) => ({ ...now, asking: null, notes: [...now.notes, note] }));
    }
  };

  const follow = (id: string, job: string, work: Work, at: { startedAt: number; isQueued: boolean }) => {
    unfollow();
    let isAnswered = false;
    let warning = "";
    setHeld((now) => ({ ...now, asking: { job, work, ...at } }));
    setLastJob(job);
    const onAsking = (change: (asking: Asking) => Asking) =>
      setHeld((now) => (now.asking?.job === job ? { ...now, asking: change(now.asking) } : now));
    following.current = followJobEvents(
      job,
      {
        state: (data) => {
          const isQueued = (data as { state: string }).state === "queued";
          onAsking((asking) => ({ ...asking, isQueued }));
        },
        step: (data) => {
          rejoins.current = 0;
          onAsking((asking) => ({ ...asking, work: applyStep(asking.work, data as AgentStep) }));
        },
        turn: (data) => {
          isAnswered = true;
          setHeld((now) => withAnswer(now, (data as { turn: AgentTurn }).turn));
        },
        note: (data) => {
          const { text, level } = data as { text: string; level: string };
          if (level === "warn") warning = text;
          else setHeld((now) => ({ ...now, notes: [text] }));
        },
        done: () => {
          unfollow();
          rejoins.current = 0;
          setHeld((now) => ended({ ...now, notes: [] }, isAnswered, warning));
          void refreshSessions();
        },
      },
      () => {
        following.current = null;
        void rejoin(id, job);
      },
    );
  };

  useEffect(() => {
    if (!isWanted) return;
    readSetup()
      .then(setSetup)
      .catch((error: Error) => setSetupProblem(error.message));
  }, [isWanted]);
  useEffect(() => unfollow, []);

  useLayoutEffect(() => {
    if (!isWanted || session === shown.current) return;
    shown.current = session;
    unfollow();
    setLastJob("");
    setHeld({ ...EMPTY, isOpening: session !== "" });
    if (!session) return;
    readSession(session)
      .then((opened) => {
        if (shown.current !== session) return;
        setHeld(openedHeld(opened));
        const busy = opened.busy;
        if (!busy) return;
        follow(session, busy.id, startWork(busy.arguments.question ?? ""), {
          startedAt: Date.now() - opened.session.seconds * 1000,
          isQueued: opened.session.state === "queued",
        });
      })
      .catch((error: Error) => {
        if (shown.current === session) setHeld({ ...EMPTY, problem: error.message });
      });
  }, [session, isWanted]);

  /**
   * Sends a question, a change or a choice, and follows it unless the user has gone to another session meanwhile.
   * Without `work`, it starts from the question as the server words it.
   */
  const send = async (request: () => Promise<AskedSession>, work?: Work) => {
    const from = shown.current;
    setHeld((now) => ({ ...now, notes: [], unanswered: null }));
    try {
      const { session: line, job } = await request();
      putSession(line);
      if (shown.current !== from) return;
      shown.current = line.id;
      follow(line.id, job.id, work ?? startWork(job.arguments.question ?? ""), {
        startedAt: Date.now(),
        isQueued: line.state === "queued",
      });
      if (!from) onStarted(line);
    } catch (error) {
      if (shown.current === from) setHeld((now) => ({ ...now, notes: [(error as Error).message] }));
    }
  };

  const ask = (question: string, scope?: CommandScope, focus?: AskedFocus) => {
    const asked = { ...(isCommandText(question) && scope ? { scope } : {}), ...(focus ? { focus } : {}) };
    const id = shown.current;
    return send(
      () => (id ? askSession(id, question, asked) : startSession(question, about, asked)),
      startWork(question),
    );
  };

  const choose = (choice: Choice) => {
    const id = shown.current ?? "";
    const last = held.turns.at(-1);
    const items = (last?.calls ?? []).map((call) => ({ kind: "call" as const, call }));
    const work = { ...startWork(last?.question ?? ""), items, plan: last?.plan ?? [] };
    return send(() => resumeSession(id, choice), work);
  };

  const change = (asked: PageChange) => send(() => changePage(shown.current ?? "", asked));

  const stop = useCallback(() => {
    const job = heldNow.current.asking?.job;
    if (job) stopQuestion(job).catch(() => undefined);
  }, []);

  return { ...held, setup, problem: held.problem || setupProblem, changed: setSetup, ask, choose, change, stop };
}
