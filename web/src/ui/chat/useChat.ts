/**
 * The Chat page's conversation: which one is open and with what (the knowledge base, model and settings, kept in the
 * browser), its turns, the question being answered, and the earlier conversations the server still holds. Asking
 * follows the question's job; one that ends without a turn (an error, Stop) stays as `failed`, with what was written
 * of it, so it can be asked again.
 */

import { useEffect, useRef, useState } from "preact/hooks";
import {
  askQuestion,
  type ChatChoices,
  type ChatSettings,
  type ChatTurn,
  readChat,
  readChoices,
  readSettings,
  stopQuestion,
  type WrittenSoFar,
} from "../../api/chat";
import { ApiError } from "../../api/client";
import { type Following, followJobEvents } from "../../api/events";
import type { MarkdownNode } from "../../blocks/bedrockTypes";
import {
  type ChatPlace,
  chatsFromText,
  type KeptChat,
  placeFromText,
  startingKb,
  startingModel,
  withChat,
  withoutChat,
} from "../../lib/chat";
import { type SettingValues, startingValues, valuesFromText } from "../../lib/settings";

const PLACE_KEY = "aa-kb-chat";
const SETTINGS_KEY = "aa-kb-chat-settings";
const CHATS_KEY = "aa-kb-chats";
const GONE = 404;

/** A question and whether it only searches. */
export interface Asking {
  question: string;
  retrieveOnly: boolean;
}

/** The question being answered: what's written of its answer so far, and its job (to stop it). */
export interface Answering extends Asking {
  written: MarkdownNode[];
  job: string;
}

/** A question that got no answer: why, and what was written before it ended. */
export interface Failed extends Asking {
  why: string;
  written: MarkdownNode[];
}

interface TurnEvent {
  chat: string;
  turn: ChatTurn;
}

interface NoteEvent {
  text: string;
}

export function kept(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function keep(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    return;
  }
}

/** The settings and what they can be: read once, the kept values (else the starting ones) put back, kept on change. */
export function useSettings() {
  const [offered, setOffered] = useState<ChatSettings | null>(null);
  const [values, setValues] = useState<SettingValues>({});
  const [problem, setProblem] = useState("");
  useEffect(() => {
    readSettings()
      .then((read) => {
        setOffered(read);
        setValues(valuesFromText(kept(SETTINGS_KEY), read.fields) ?? startingValues(read.starting, read.fields));
      })
      .catch((error: Error) => setProblem(error.message));
  }, []);
  const change = (next: SettingValues) => {
    setValues(next);
    keep(SETTINGS_KEY, next);
  };
  const reset = () => {
    if (offered) change(startingValues(offered.starting, offered.fields));
  };
  return { offered, values, change, reset, problem };
}

/** The earlier conversations, kept in the browser as they change. */
function useEarlierChats() {
  const [chats, setChats] = useState<KeptChat[]>(() => chatsFromText(kept(CHATS_KEY), Date.now()));
  const change = (next: (now: KeptChat[]) => KeptChat[]) =>
    setChats((now) => {
      const changed = next(now);
      keep(CHATS_KEY, changed);
      return changed;
    });
  return {
    chats,
    put: (chat: KeptChat) => change((now) => withChat(now, chat)),
    drop: (id: string) => change((now) => withoutChat(now, id)),
  };
}

function isGone(error: unknown): boolean {
  return error instanceof ApiError && error.status === GONE;
}

/** `askedKb` is the knowledge base the address names ('' for none): a kept conversation on another one isn't opened. */
export function useChat(settings: SettingValues, askedKb = "") {
  const [choices, setChoices] = useState<ChatChoices | null>(null);
  const [problem, setProblem] = useState("");
  const [place, setPlace] = useState<ChatPlace>(() => placeFromText(kept(PLACE_KEY)));
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [answering, setAnswering] = useState<Answering | null>(null);
  const [failed, setFailed] = useState<Failed | null>(null);
  const [note, setNote] = useState("");
  const [isOpening, setOpening] = useState(Boolean(place.chat));
  const earlier = useEarlierChats();
  const following = useRef<Following | null>(null);

  useEffect(() => keep(PLACE_KEY, place), [place]);

  /** Draws a conversation the server holds, on its own knowledge base; one it has forgotten leaves the list. */
  const open = async (chat: string, on: Partial<ChatPlace> = {}): Promise<void> => {
    setOpening(true);
    setFailed(null);
    setNote("");
    try {
      const read = await readChat(chat);
      setTurns(read.turns);
      setPlace((now) => ({ ...now, ...on, chat }));
    } catch (error) {
      setPlace((now) => ({ ...now, chat: "" }));
      if (isGone(error)) earlier.drop(chat);
      if (on.kb || !isGone(error)) setNote((error as Error).message);
    } finally {
      setOpening(false);
    }
  };

  useEffect(() => {
    readChoices()
      .then((read) => {
        setChoices(read);
        const kb = startingKb(read.kbs, place.kb, askedKb);
        const leavesChat = askedKb !== "" && kb !== place.kb;
        if (askedKb && place.chat && !leavesChat) open(place.chat);
        else if (askedKb) setOpening(false);
        setPlace((now) => ({
          ...now,
          kb,
          chat: leavesChat ? "" : now.chat,
          model: startingModel(read.models, now.model, read.default_model),
        }));
      })
      .catch((error: Error) => {
        setProblem(error.message);
        if (askedKb) setOpening(false);
      });
    if (place.chat && !askedKb) open(place.chat);
    return () => following.current?.close();
  }, []);

  const startOver = () => {
    setTurns([]);
    setFailed(null);
    setNote("");
    setPlace((now) => ({ ...now, chat: "" }));
  };

  const pickKb = (kb: string) => {
    startOver();
    setPlace((now) => ({ ...now, kb }));
  };

  const pickModel = (model: string) => setPlace((now) => ({ ...now, model }));

  const keepTurn = ({ chat, turn }: TurnEvent, before: ChatTurn[]) => {
    setTurns([...before, turn]);
    earlier.put({
      id: chat,
      title: before[0]?.question ?? turn.question,
      kb: turn.kb.id,
      kbName: turn.kb.name,
      model: place.model,
      questions: before.length + 1,
      at: new Date().toISOString(),
    });
  };

  const ask = async ({ question, retrieveOnly }: Asking): Promise<void> => {
    if (answering) return;
    const asking: Asking = { question, retrieveOnly };
    const before = place.chat ? turns : [];
    const said: string[] = [];
    let written: MarkdownNode[] = [];
    let isAnswered = false;
    const end = (why: string) => {
      setAnswering(null);
      if (isAnswered) setNote(why);
      else setFailed({ ...asking, why: why || "It ended without an answer.", written });
    };
    setTurns(before);
    setFailed(null);
    setNote("");
    setAnswering({ ...asking, written, job: "" });
    try {
      const asked = await askQuestion(question, { ...place, retrieveOnly, settings });
      setPlace((now) => ({ ...now, chat: asked.chat }));
      setAnswering({ ...asking, written, job: asked.job.id });
      following.current = followJobEvents(
        asked.job.id,
        {
          text: (data) => {
            written = (data as WrittenSoFar).blocks;
            setAnswering((now) => (now ? { ...now, written } : now));
          },
          turn: (data) => {
            isAnswered = true;
            keepTurn(data as TurnEvent, before);
          },
          note: (data) => said.push((data as NoteEvent).text),
          done: () => end(said.join(" ")),
        },
        () => end("Lost the connection to the server while it answered."),
      );
    } catch (error) {
      if (isGone(error)) {
        earlier.drop(place.chat);
        setPlace((now) => ({ ...now, chat: "" }));
      }
      end((error as Error).message);
    }
  };

  const stop = () => {
    if (answering?.job) stopQuestion(answering.job).catch(() => undefined);
  };

  return {
    choices,
    problem,
    place,
    turns,
    answering,
    failed,
    note,
    isOpening,
    earlier: earlier.chats,
    open,
    startOver,
    pickKb,
    pickModel,
    ask,
    stop,
  };
}
