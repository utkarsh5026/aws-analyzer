/**
 * Searching a function's runs in plain words, on its Logs tab: *Ask in words* sends what's typed to the agent's model
 * (POST /api/lambda_functions/ask-logs), which writes the search, and the tab runs it; under the box, what the words
 * were read as, each part with a ✕. Below that, what the read left out: a limit that stopped it short is asked about
 * (raise it, or keep what's there), and days the log group no longer has are named.
 */

import { Layers, X } from "lucide-preact";
import { useState } from "preact/hooks";
import { api } from "../../api/client";
import type { ReadMore, RunsPage } from "../../api/types";
import { type AskedSearch, askBody, keptWords, moreWords, raiseWords, searchParts } from "../../lib/logAsk";
import { toggleAsk } from "../../state";
import { AgentMark } from "../agent/parts";
import { Icon } from "../Icon";
import { GHOST, QUIET, STATUS } from "../look";
import { SmallTrouble } from "../nim/Said";

const MARK_SIZE = 18;
const STRIP = [
  "aa-runs-asked tw:flex tw:flex-wrap tw:items-center tw:gap-[6px_8px] tw:py-2 tw:px-3 tw:rounded-[10px]",
  "tw:bg-accent-soft tw:text-[.85rem]",
].join(" ");
const PART = [
  "aa-runs-part tw:inline-flex tw:items-center tw:gap-1.5 tw:py-0.5 tw:pl-2 tw:pr-1 tw:rounded-md tw:bg-surface",
  "tw:border tw:border-line tw:[&_code]:text-[.8rem] tw:[&_code]:[overflow-wrap:anywhere]",
].join(" ");
const DROP = [
  "tw:inline-grid tw:place-items-center tw:border-0 tw:[background:none] tw:p-0.5 tw:rounded tw:cursor-pointer",
  "tw:text-muted tw:hover:text-ink",
].join(" ");
const MORE = [
  "aa-runs-more tw:flex tw:flex-wrap tw:items-center tw:gap-[8px_14px] tw:py-2.5 tw:px-3.5 tw:rounded-[10px]",
  "tw:bg-warn-soft tw:text-[.88rem]",
].join(" ");
const RAISE = [
  "aa-runs-raise tw:py-1.5 tw:px-3 tw:border-0 tw:rounded-lg tw:bg-accent tw:text-surface! tw:font-medium",
  "tw:cursor-pointer tw:hover:bg-accent-deep",
].join(" ");

/** The searches asked for in words, by the address each came to, for the session: what was asked, and how it was read. */
const askedAt = new Map<string, AskedSearch>();

export interface LogAsker {
  isAsking: boolean;
  problem: string;
  ask: (words: string) => void;
}

/** Asks for a search in words, and goes to the address it comes to (`routeOf`). */
export function useAskLogs(
  name: string,
  page: RunsPage | null,
  window: string,
  routeOf: (found: AskedSearch) => string,
): LogAsker {
  const [isAsking, setAsking] = useState(false);
  const [problem, setProblem] = useState("");
  const ask = async (words: string) => {
    setAsking(true);
    setProblem("");
    const from = location.hash;
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    try {
      const found = await api<AskedSearch>("api/lambda_functions/ask-logs", askBody(words, page, window, zone));
      const route = routeOf(found);
      askedAt.set(askedKey(name, route), found);
      if (location.hash === from) location.hash = route;
    } catch (failed) {
      setProblem(failed instanceof Error ? failed.message : String(failed));
    } finally {
      setAsking(false);
    }
  };
  return { isAsking, problem, ask };
}

function askedKey(name: string, route: string): string {
  return `${name} ${route}`;
}

/** What was asked for in words when `route` is where it led, null when it was typed as a search. */
export function askedFor(name: string, route: string): AskedSearch | null {
  return askedAt.get(askedKey(name, route)) ?? null;
}

interface AskButtonProps {
  typed: string;
  asker: LogAsker;
  onEmpty: () => void;
}

/** *Ask in words*, beside Search. With nothing typed, it goes to the box. */
export function AskButton({ typed, asker, onEmpty }: AskButtonProps) {
  return (
    <button
      class={`${GHOST} aa-runs-ask tw:inline-flex tw:items-center tw:gap-1.5`}
      type="button"
      disabled={asker.isAsking}
      title="Say what you're after, like: payment errors slower than 5 seconds in the last 20 days. The agent's model writes the search; no log line is sent to it."
      onClick={() => (typed.trim() ? asker.ask(typed.trim()) : onEmpty())}
    >
      <AgentMark size={MARK_SIZE} />
      {asker.isAsking ? "Writing the search…" : "Ask in words"}
    </button>
  );
}

/** Why there's no search for what was asked, with where a model is picked. */
export function AskProblem({ problem }: { problem: string }) {
  if (!problem) return null;
  return (
    <div class="aa-runs-ask-problem tw:flex tw:flex-wrap tw:items-baseline tw:gap-3">
      <SmallTrouble class={STATUS}>{problem}</SmallTrouble>
      <a class="tw:text-[.85rem]" href="#/agent">
        Open the Agent page, where its model is picked
      </a>
    </div>
  );
}

interface ReadAsProps {
  asked: AskedSearch | null;
  search: string;
  where: string;
  onChange: (search: string, where: string) => void;
}

/** What the words were read as, or the two parts of a search that has both; nothing for a search typed in the box. */
export function ReadAs({ asked, search, where, onChange }: ReadAsProps) {
  const parts = searchParts(search, where);
  if (!asked && !parts.length) return null;
  return (
    <div class={STRIP} role="status">
      {asked ? <span>{`“${asked.asked}” was read as`}</span> : null}
      {parts.map((part) => (
        <span key={part.label} class={PART}>
          <span class="tw:text-muted">{part.label}</span>
          <code>{part.text}</code>
          <button
            type="button"
            class={DROP}
            aria-label={`Drop ${part.text}`}
            onClick={() => onChange(part.without.search, part.without.where)}
          >
            <Icon of={X} alone size={13} />
          </button>
        </span>
      ))}
      {asked && !parts.length && search ? <code class={PART}>{search}</code> : null}
      {asked && !search ? <span>a time, with no words to look for</span> : null}
      {asked?.note ? <span class="tw:text-muted">{asked.note}</span> : null}
      {asked?.is_question ? (
        <>
          <span>These are the runs it's about; a search can't say why.</span>
          <button type="button" class={GHOST} onClick={() => toggleAsk(true)}>
            Ask the agent
          </button>
        </>
      ) : null}
    </div>
  );
}

interface LeftOutProps {
  more: ReadMore | null | undefined;
  kept: RunsPage["kept"];
  when: (iso: string) => string;
  onRaise: (lines: number) => void;
  onKeep: () => void;
}

/** What the read left out: its limit, with the bigger one it needs, and the days the log group no longer has. */
export function LeftOut({ more, kept, when, onRaise, onKeep }: LeftOutProps) {
  const next = more?.next;
  return (
    <>
      {more ? (
        <section class={MORE} aria-label="This search stopped at its limit">
          <p class="tw:m-0 tw:flex-[1_1_420px]">
            {moreWords(more, when)} {raiseWords(more)}
          </p>
          {next ? (
            <button type="button" class={RAISE} onClick={() => onRaise(next)}>
              <Icon of={Layers} />
              {` Read up to ${next.toLocaleString("en-US")} lines`}
            </button>
          ) : null}
          <button type="button" class={GHOST} onClick={onKeep}>
            Keep these
          </button>
        </section>
      ) : null}
      {kept ? <p class={`${QUIET} aa-runs-kept tw:m-0 tw:text-warn!`}>{keptWords(kept)}</p> : null}
    </>
  );
}
