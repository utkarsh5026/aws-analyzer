/**
 * Bedrock chat's page: a conversation with a knowledge base. Pick the knowledge base and model, type a question, and
 * the answer is written in as Bedrock streams it, then drawn with its cited spans, what to look at and its sources.
 * A question follows up on the ones before it, as the notebook's chat does; New chat starts over, and Search only asks
 * Retrieve for the passages without an answer. The Settings beside it are what every question is sent with. The
 * conversation is kept by the server and its ID here, so a reload draws it again; the settings are kept here.
 */

import { Plus, Square } from "lucide-preact";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import {
  type AskOptions,
  askQuestion,
  type ChatChoices,
  type ChatSettings,
  type ChatTurn,
  readChat,
  readChoices,
  readSettings,
  stopQuestion,
} from "../../api/chat";
import { type Following, follow } from "../../api/events";
import type { Service } from "../../api/types";
import { PlainReport } from "../../blocks/Report";
import { type ChatPlace, isSendKey, placeFromText, startingKb, startingModel, turnFacts } from "../../lib/chat";
import { kbChoices, modelChoices } from "../../lib/choices";
import { type SettingValues, startingValues, valuesFromText } from "../../lib/settings";
import { Crumbs } from "../bits";
import { Icon } from "../Icon";
import { ChoicePicker, type PickerWords } from "./ChoicePicker";
import { Settings } from "./Settings";

const PLACE_KEY = "aa-kb-chat";
const SETTINGS_KEY = "aa-kb-chat-settings";

/** The question being answered: its words, the answer so far, and its job (to stop it). */
interface Answering {
  question: string;
  text: string;
  job: string;
  retrieveOnly: boolean;
}

interface TextEvent {
  text: string;
}

interface TurnEvent {
  chat: string;
  turn: ChatTurn;
}

interface NoteEvent {
  text: string;
}

function kept(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function keep(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    return;
  }
}

function keptPlace(): ChatPlace {
  return placeFromText(kept(PLACE_KEY));
}

/** The settings and what they can be: read once, the kept values (else the starting ones) put back, kept on change. */
function useSettings(): {
  offered: ChatSettings | null;
  values: SettingValues;
  setValues: (values: SettingValues) => void;
  reset: () => void;
  problem: string;
} {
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
  return { offered, values, setValues: change, reset, problem };
}

const KB_WORDS: PickerWords = {
  label: "Knowledge base",
  one: "knowledge base",
  many: "knowledge bases",
  none: "No knowledge bases in this region",
};
const MODEL_WORDS: PickerWords = {
  label: "Model",
  one: "model",
  many: "models",
  none: "No text models in this region",
};

function Pickers({
  choices,
  problem,
  place,
  busy,
  onChange,
}: {
  choices: ChatChoices | null;
  problem: string;
  place: ChatPlace;
  busy: boolean;
  onChange: (place: ChatPlace) => void;
}) {
  const kbs = useMemo(() => (choices ? kbChoices(choices.kbs) : null), [choices]);
  const models = useMemo(() => (choices ? modelChoices(choices.models) : null), [choices]);
  return (
    <div class="aa-chat-pickers">
      <ChoicePicker
        words={KB_WORDS}
        choices={kbs}
        problem={problem}
        value={place.kb}
        disabled={busy}
        onPick={(kb) => onChange({ ...place, chat: "", kb })}
      />
      <ChoicePicker
        words={MODEL_WORDS}
        choices={models}
        problem={problem}
        value={place.model}
        disabled={busy}
        onPick={(model) => onChange({ ...place, model })}
      />
    </div>
  );
}

function Question({ text }: { text: string }) {
  return (
    <div class="aa-chat-question">
      <p>{text}</p>
    </div>
  );
}

function Turn({ turn }: { turn: ChatTurn }) {
  return (
    <article class="aa-chat-turn">
      <Question text={turn.question} />
      <div class="aa-chat-answer">
        <PlainReport report={turn.report} service="bedrock_chat" />
        <p class="aa-chat-facts">
          {turnFacts(turn).map((fact) => (
            <span key={fact}>{fact}</span>
          ))}
        </p>
      </div>
    </article>
  );
}

function Writing({ answering, onStop }: { answering: Answering; onStop: () => void }) {
  const waiting = answering.retrieveOnly ? "Searching…" : "Reading the knowledge base…";
  return (
    <article class="aa-chat-turn" aria-busy="true">
      <Question text={answering.question} />
      <div class="aa-chat-answer aa-chat-writing">
        <p class="aa-chat-streamed" aria-live="polite">
          {answering.text || <span class="aa-chat-waiting">{waiting}</span>}
        </p>
        <button class="aa-ghost" type="button" onClick={onStop}>
          <Icon of={Square} />
          Stop
        </button>
      </div>
    </article>
  );
}

function Empty({ choices }: { choices: ChatChoices }) {
  if (!choices.kbs.length) {
    return (
      <p class="aa-chat-empty">
        There are no knowledge bases in {choices.region || "this region"}. They're regional: start aws-analyzer serve
        with --region to look in another.
      </p>
    );
  }
  return (
    <p class="aa-chat-empty">
      Ask the knowledge base a question. Its answer cites the passages it used; follow-up questions keep the
      conversation, and Search only shows the passages a question finds, without an answer.
    </p>
  );
}

function Composer({ busy, onSend }: { busy: boolean; onSend: (text: string, retrieveOnly: boolean) => void }) {
  const [text, setText] = useState("");
  const [retrieveOnly, setRetrieveOnly] = useState(false);
  const send = () => {
    if (busy || !text.trim()) return;
    onSend(text.trim(), retrieveOnly);
    setText("");
  };
  return (
    <form
      class="aa-chat-composer"
      onSubmit={(event) => {
        event.preventDefault();
        send();
      }}
    >
      <textarea
        aria-label="Your question"
        placeholder="Ask a question… (Enter sends, Shift+Enter starts a new line)"
        rows={2}
        value={text}
        onInput={(event) => setText(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (!isSendKey(event)) return;
          event.preventDefault();
          send();
        }}
      />
      <div class="aa-chat-send">
        <label class="aa-chat-only">
          <input
            type="checkbox"
            checked={retrieveOnly}
            onChange={(event) => setRetrieveOnly(event.currentTarget.checked)}
          />
          Search only
        </label>
        <button class="aa-run" type="submit" disabled={busy || !text.trim()}>
          {retrieveOnly ? "Search" : "Ask"}
        </button>
      </div>
    </form>
  );
}

/** Follows a question's job: its text as it's written, then its turn; a note when it couldn't be answered. */
function followAnswer(
  job: string,
  handlers: {
    onText: (text: string) => void;
    onTurn: (event: TurnEvent) => void;
    onNote: (text: string) => void;
    onDone: () => void;
  },
): Following {
  return follow(
    `api/jobs/${encodeURIComponent(job)}/events`,
    {
      text: (data) => handlers.onText((data as TextEvent).text),
      turn: (data) => handlers.onTurn(data as TurnEvent),
      note: (data) => handlers.onNote((data as NoteEvent).text),
      done: () => handlers.onDone(),
    },
    () => {
      handlers.onNote("Lost the connection to the server while it answered.");
      handlers.onDone();
    },
  );
}

/** The Chat page: pickers on top, the conversation, and the question box under it. */
export function ChatPage({ service }: { service: Service }) {
  const [choices, setChoices] = useState<ChatChoices | null>(null);
  const [problem, setProblem] = useState("");
  const [place, setPlace] = useState<ChatPlace>(keptPlace);
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [answering, setAnswering] = useState<Answering | null>(null);
  const [notes, setNotes] = useState<string[]>([]);
  const following = useRef<Following | null>(null);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const kept = keptPlace();
    readChoices()
      .then((read) => {
        setChoices(read);
        setPlace({
          ...kept,
          kb: startingKb(read.kbs, kept.kb),
          model: startingModel(read.models, kept.model, read.default_model),
        });
      })
      .catch((error: Error) => setProblem(error.message));
    if (kept.chat) {
      readChat(kept.chat)
        .then((read) => setTurns(read.turns))
        .catch(() => setPlace((now) => ({ ...now, chat: "" })));
    }
    return () => following.current?.close();
  }, []);

  const settings = useSettings();
  useEffect(() => keep(PLACE_KEY, place), [place]);
  useEffect(() => end.current?.scrollIntoView({ block: "end" }), [turns.length, answering?.text, notes.length]);

  const changePlace = (next: ChatPlace) => {
    if (next.chat !== place.chat) setTurns([]);
    setNotes([]);
    setPlace(next);
  };

  const send = async (question: string, retrieveOnly: boolean) => {
    setNotes([]);
    const options: AskOptions = {
      chat: place.chat,
      kb: place.kb,
      model: place.model,
      retrieveOnly,
      settings: settings.values,
    };
    setAnswering({ question, text: "", job: "", retrieveOnly });
    try {
      const asked = await askQuestion(question, options);
      if (asked.chat !== place.chat) setPlace((now) => ({ ...now, chat: asked.chat }));
      setAnswering({ question, text: "", job: asked.job.id, retrieveOnly });
      following.current = followAnswer(asked.job.id, {
        onText: (text) => setAnswering((now) => (now ? { ...now, text } : now)),
        onTurn: (event) => setTurns((now) => [...now, event.turn]),
        onNote: (text) => setNotes((now) => [...now, text]),
        onDone: () => setAnswering(null),
      });
    } catch (error) {
      setNotes([(error as Error).message]);
      setAnswering(null);
    }
  };

  const stop = () => {
    if (answering?.job) stopQuestion(answering.job).catch(() => undefined);
  };

  const busy = answering !== null;
  return (
    <section class="aa-chat">
      <Crumbs service={service} group="Chat" />
      <header class="aa-chat-head">
        <h1>Chat with a knowledge base</h1>
        <button
          class="aa-ghost"
          type="button"
          disabled={busy || !turns.length}
          onClick={() => changePlace({ ...place, chat: "" })}
        >
          <Icon of={Plus} />
          New chat
        </button>
      </header>
      {problem ? <p class="aa-chat-problem">Couldn't read the knowledge bases and models: {problem}</p> : null}
      {choices?.problems.map((said) => (
        <p class="aa-chat-problem" key={said}>
          {said}
        </p>
      ))}
      <Pickers choices={choices} problem={problem} place={place} busy={busy} onChange={changePlace} />
      <div class="aa-chat-body">
        <div class="aa-chat-main">
          <div class="aa-chat-log">
            {choices && !turns.length && !answering ? <Empty choices={choices} /> : null}
            {turns.map((turn) => (
              <Turn key={turn.number} turn={turn} />
            ))}
            {answering ? <Writing answering={answering} onStop={stop} /> : null}
            {notes.map((note) => (
              <p class="aa-chat-problem" key={note}>
                {note}
              </p>
            ))}
            <div ref={end} />
          </div>
          <Composer busy={busy || !place.kb} onSend={send} />
        </div>
        {settings.offered ? (
          <Settings
            fields={settings.offered.fields}
            values={settings.values}
            busy={busy}
            onChange={settings.setValues}
            onReset={settings.reset}
          />
        ) : (
          <p class="aa-chat-problem">
            {settings.problem ? `Couldn't read the settings: ${settings.problem}` : "Reading the settings…"}
          </p>
        )}
      </div>
    </section>
  );
}
