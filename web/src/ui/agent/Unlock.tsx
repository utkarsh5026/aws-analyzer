/**
 * The agent's passphrase lock on the page (server/agent_chat.py's unlock and lock): while the agent has a passphrase
 * and this browser hasn't unlocked it, the page is only this card, a box for the passphrase and Unlock, so nobody who
 * doesn't know it asks through the agent or reads its conversation. After a few wrong passphrases the button waits,
 * counting down the seconds the server says. Once unlocked, the Lock button beside the model ends this browser's
 * unlock at once (it ends by itself after the minutes the card says, unused).
 */

import { Lock, LockOpen } from "lucide-preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { type AgentLock, type AgentSetup, lockAgent, readSetup, unlockAgent } from "../../api/agent";
import { GHOST, RUN } from "../look";
import { AgentMark } from "./parts";

const TICK_MS = 1000;

const CARD = [
  "aa-ag-lock tw:w-full tw:max-w-[460px] tw:mx-auto tw:mt-[12vh] tw:flex tw:flex-col tw:items-center tw:gap-4",
  "tw:py-8 tw:px-7 tw:border tw:border-line tw:rounded-2xl tw:bg-surface tw:text-center",
  "tw:[box-shadow:0_18px_40px_-28px_rgba(43,38,34,.35)]",
  "tw:[animation:aa-rise_.35s_ease_both] tw:motion-reduce:[animation:none]",
].join(" ");
const BOX = [
  "aa-ag-passphrase tw:w-full tw:h-10 tw:px-3 tw:border tw:border-line-2 tw:rounded-lg tw:bg-page",
  "tw:[&:is(html_*)]:text-ink tw:[&:is(html_*)]:[font:inherit]",
].join(" ");
const PROBLEM =
  "tw:m-0 tw:w-full tw:py-2 tw:px-3 tw:border-l-3 tw:border-l-warn tw:bg-warn-soft tw:text-[.86rem] tw:text-left";

/** Seconds left of a wait, counting down once a second. */
function useCountdown(seconds: number): number {
  const [left, setLeft] = useState(seconds);
  useEffect(() => setLeft(seconds), [seconds]);
  useEffect(() => {
    if (left <= 0) return undefined;
    const timer = window.setTimeout(() => setLeft((now) => Math.max(0, now - 1)), TICK_MS);
    return () => window.clearTimeout(timer);
  }, [left]);
  return left;
}

/** The card a locked agent shows instead of the page. */
export function LockScreen({ lock, onUnlocked }: { lock: AgentLock; onUnlocked: (setup: AgentSetup) => void }) {
  const [passphrase, setPassphrase] = useState("");
  const [problem, setProblem] = useState("");
  const [working, setWorking] = useState(false);
  const [wait, setWait] = useState(lock.wait);
  const left = useCountdown(wait);
  const box = useRef<HTMLInputElement>(null);

  useEffect(() => box.current?.focus(), []);

  const unlock = async (event: Event) => {
    event.preventDefault();
    if (!passphrase || left > 0) return;
    setWorking(true);
    setProblem("");
    try {
      const setup = await unlockAgent(passphrase);
      setPassphrase("");
      onUnlocked(setup);
    } catch (error) {
      setProblem((error as Error).message);
      setPassphrase("");
      const now = await readSetup().catch(() => null);
      if (now) setWait(now.lock.wait);
      box.current?.focus();
    } finally {
      setWorking(false);
    }
  };

  return (
    <form class={CARD} onSubmit={unlock}>
      <AgentMark size={44} />
      <h2 class="tw:m-0 tw:text-[1.2rem] tw:font-semibold tw:inline-flex tw:items-center tw:gap-2">
        <Lock size={17} aria-hidden="true" /> The agent is locked
      </h2>
      <p class="tw:m-0 tw:text-muted tw:text-[.9rem] tw:leading-[1.55]">
        Its model keys are sealed with a passphrase, because this machine is shared. Type the passphrase to ask
        questions from this browser; it stays unlocked while you use it, and locks itself after {lock.minutes} minutes
        unused.
      </p>
      <label class="tw:w-full tw:flex tw:flex-col tw:gap-1 tw:text-left tw:text-[.8rem] tw:text-muted">
        Passphrase
        <input
          ref={box}
          class={BOX}
          type="password"
          autocomplete="current-password"
          value={passphrase}
          onInput={(event) => setPassphrase(event.currentTarget.value)}
        />
      </label>
      {problem ? <p class={PROBLEM}>{problem}</p> : null}
      <button class={`${RUN} tw:w-full tw:justify-center`} type="submit" disabled={working || !passphrase || left > 0}>
        <LockOpen size={15} aria-hidden="true" />
        {left > 0 ? `Try again in ${left}s` : working ? "Checking…" : "Unlock"}
      </button>
    </form>
  );
}

/** The button that ends this browser's unlock, shown while the agent has a passphrase. */
export function LockButton({ lock, onLocked }: { lock: AgentLock; onLocked: (setup: AgentSetup) => void }) {
  if (!lock.has_passphrase) return null;
  const lockNow = () => {
    lockAgent()
      .then(onLocked)
      .catch(() => undefined);
  };
  return (
    <button
      type="button"
      class={GHOST}
      onClick={lockNow}
      title={`Locks the agent for this browser now (it locks itself after ${lock.minutes} minutes unused)`}
    >
      <Lock size={14} aria-hidden="true" /> Lock
    </button>
  );
}
