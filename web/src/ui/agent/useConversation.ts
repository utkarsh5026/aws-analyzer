/**
 * The agent's conversation as the Agent page and the Ask drawer both hold it: what the server set up (the model,
 * its commands), the answers so far, the question being worked on (followed through its job's events, each step
 * merged into its Work), the work each answer was watched doing (its thoughts between the calls, which an answer
 * doesn't keep), the notes a question left, and what to do with it all: ask (with a command's scope and the page's
 * focus), choose on a big read, stop, start over. There's one conversation per server, so the page and the
 * drawer show the same one.
 */

import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import {
  type AgentSetup,
  type AgentStep,
  type AgentTurn,
  type AskedFocus,
  askAgent,
  type CommandScope,
  newConversation,
  readSetup,
  resumeAgent,
} from "../../api/agent";
import { stopQuestion } from "../../api/chat";
import { type Following, followJobEvents } from "../../api/events";
import { applyStep, startWork, turnKey, type Work, type WorkItem, withTurn } from "../../lib/agent";
import { isCommandText } from "../../lib/agentCommands";

export interface Asking {
  job: string;
  work: Work;
  startedAt: number;
}

export type Choice = "go" | "smaller" | "skip";

export interface Conversation {
  setup: AgentSetup | null;
  /** Why the agent couldn't be opened, '' when it could. */
  problem: string;
  turns: AgentTurn[];
  /** The answers that came while the page was open (their paragraphs come in one after another). */
  fresh: Set<string>;
  asking: Asking | null;
  /** What each answer that came while the page was open was watched doing, by its key, for its trail. */
  watched: Map<string, WorkItem[]>;
  notes: string[];
  /** Takes a new setup (the model switched), with the conversation it brings. */
  changed: (setup: AgentSetup) => void;
  ask: (question: string, scope?: CommandScope, focus?: AskedFocus) => Promise<void>;
  choose: (choice: Choice) => Promise<void>;
  stop: () => void;
  startOver: () => Promise<void>;
}

export function useConversation(): Conversation {
  const [setup, setSetup] = useState<AgentSetup | null>(null);
  const [problem, setProblem] = useState("");
  const [turns, setTurns] = useState<AgentTurn[]>([]);
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  const [asking, setAsking] = useState<Asking | null>(null);
  const [notes, setNotes] = useState<string[]>([]);
  const [watched, setWatched] = useState<Map<string, WorkItem[]>>(new Map());
  const following = useRef<Following | null>(null);
  const askingNow = useRef<Asking | null>(null);
  askingNow.current = asking;

  const follow = useCallback((job: string, work: Work) => {
    following.current?.close();
    setAsking({ job, work, startedAt: Date.now() });
    const done = () => {
      following.current?.close();
      following.current = null;
      setAsking(null);
    };
    following.current = followJobEvents(
      job,
      {
        step: (data) =>
          setAsking((now) => (now && now.job === job ? { ...now, work: applyStep(now.work, data as AgentStep) } : now)),
        turn: (data) => {
          const turn = (data as { turn: AgentTurn }).turn;
          const items = askingNow.current?.job === job ? askingNow.current.work.items : [];
          setTurns((now) => withTurn(now, turn));
          setFresh((now) => new Set(now).add(turnKey(turn)));
          setWatched((now) => new Map(now).set(turnKey(turn), items));
        },
        note: (data) => setNotes((now) => [...now, (data as { text: string }).text]),
        done,
      },
      () => {
        setNotes((now) => [...now, "Lost the connection to the server while the agent worked."]);
        done();
      },
    );
  }, []);

  useEffect(() => {
    readSetup()
      .then((loaded) => {
        setSetup(loaded);
        setTurns(loaded.turns);
        const busy = loaded.busy;
        if (busy) follow(busy.id, startWork(busy.arguments.question ?? ""));
      })
      .catch((error: Error) => setProblem(error.message));
    return () => following.current?.close();
  }, [follow]);

  const ask = async (question: string, scope?: CommandScope, focus?: AskedFocus) => {
    setNotes([]);
    try {
      const { job } = await askAgent(question, false, isCommandText(question) ? scope : undefined, focus);
      follow(job.id, startWork(question));
    } catch (error) {
      setNotes([(error as Error).message]);
    }
  };

  const choose = async (choice: Choice) => {
    const last = turns.at(-1);
    setNotes([]);
    try {
      const { job } = await resumeAgent(choice);
      const work = startWork(last?.question ?? "");
      const items = (last?.calls ?? []).map((call) => ({ kind: "call" as const, call }));
      follow(job.id, { ...work, items, plan: last?.plan ?? [] });
    } catch (error) {
      setNotes([(error as Error).message]);
    }
  };

  const stop = () => {
    if (asking) stopQuestion(asking.job).catch(() => undefined);
  };

  const startOver = async () => {
    try {
      const conversation = await newConversation();
      setTurns(conversation.turns);
      setNotes([]);
    } catch (error) {
      setNotes([(error as Error).message]);
    }
  };

  const changed = (next: AgentSetup) => {
    setSetup(next);
    setTurns(next.turns);
  };

  return { setup, problem, turns, fresh, asking, watched, notes, changed, ask, choose, stop, startOver };
}
