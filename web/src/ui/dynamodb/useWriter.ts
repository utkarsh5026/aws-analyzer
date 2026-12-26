/**
 * A table's conversation with the Query writer: its turns, the request being worked on (followed through its job's
 * events, and picked back up after a reload or a lost stream), the notes it left, and asking, stopping and starting over.
 */

import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import type { AgentStep } from "../../api/agent";
import { stopQuestion } from "../../api/chat";
import { type Following, followJobEvents } from "../../api/events";
import {
  askWriter,
  readWriter,
  restartWriter,
  type WriterRequest,
  type WriterSetup,
  type WriterTurn,
} from "../../api/queryWriter";
import { applyStep, startWork, type Work } from "../../lib/agent";
import { requestWords } from "../../lib/queryWriter";

const REJOINS_MOST = 3;

export interface Writing {
  job: string;
  work: Work;
  startedAt: number;
}

export interface Writer {
  setup: WriterSetup | null;
  /** Why the tab couldn't be opened, '' when it could. */
  problem: string;
  turns: WriterTurn[];
  writing: Writing | null;
  notes: string[];
  ask: (request: WriterRequest) => Promise<void>;
  stop: () => void;
  startOver: () => Promise<void>;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function useWriter(table: string): Writer {
  const [setup, setSetup] = useState<WriterSetup | null>(null);
  const [problem, setProblem] = useState("");
  const [turns, setTurns] = useState<WriterTurn[]>([]);
  const [writing, setWriting] = useState<Writing | null>(null);
  const [notes, setNotes] = useState<string[]>([]);
  const following = useRef<Following | null>(null);
  const rejoins = useRef(0);

  const letGo = () => {
    following.current?.close();
    following.current = null;
  };

  const follow = useCallback((job: string, words: string) => {
    letGo();
    setWriting({ job, work: startWork(words), startedAt: Date.now() });
    const step = (data: unknown) => {
      rejoins.current = 0;
      setWriting((now) => (now?.job === job ? { ...now, work: applyStep(now.work, data as AgentStep) } : now));
    };
    const turn = (data: unknown) => {
      const made = (data as { turn: WriterTurn }).turn;
      setTurns((now) => [...now.filter((each) => each.number !== made.number), made]);
    };
    const note = (data: unknown) => setNotes((now) => [...now, (data as { text: string }).text]);
    const done = () => {
      letGo();
      setWriting(null);
    };
    following.current = followJobEvents(job, { step, turn, note, done }, () => void open());
  }, []);

  /** Reads where the conversation is, and follows a request still being worked on. */
  const open = useCallback(async () => {
    letGo();
    try {
      if (rejoins.current > REJOINS_MOST)
        throw new Error("The connection to the server kept dropping: reload the page.");
      rejoins.current += 1;
      const loaded = await readWriter(table);
      setSetup(loaded);
      setTurns(loaded.turns);
      if (loaded.busy) follow(loaded.busy.id, loaded.busy.arguments.question ?? "");
      else setWriting(null);
    } catch (error) {
      setWriting(null);
      setProblem(messageOf(error));
    }
  }, [table, follow]);

  useEffect(() => {
    rejoins.current = 0;
    void open();
    return letGo;
  }, [open]);

  const ask = async (request: WriterRequest) => {
    setNotes([]);
    try {
      const { job } = await askWriter(table, request);
      follow(job.id, requestWords(request));
    } catch (error) {
      setNotes([messageOf(error)]);
    }
  };

  const stop = () => {
    if (writing) stopQuestion(writing.job).catch(() => undefined);
  };

  const startOver = async () => {
    try {
      setTurns((await restartWriter(table)).turns);
      setNotes([]);
    } catch (error) {
      setNotes([messageOf(error)]);
    }
  };

  return { setup, problem, turns, writing, notes, ask, stop, startOver };
}
