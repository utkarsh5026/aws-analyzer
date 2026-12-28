/**
 * A function's calls as the server keeps them (server/invoke_calls.py): read when the tab opens, again and again while
 * any hasn't answered, and changed by sending one, taking one back or clearing the ones that are over.
 */

import { useEffect, useRef, useState } from "preact/hooks";
import { type CallsLook, clearCalls, type InvokeAsked, lookAtCalls, sendCall, takeBackCall } from "../../../api/invoke";
import { afterLook, type Calls, isUnanswered, NO_CALLS } from "../../../lib/invokeCalls";
import { useAllFollowedHere } from "../../../notifications";

const LOOK_EVERY_MS = 700;
const LOOK_AGAIN_MS = 3000;
const NOTICE_PREFIX = "invoke|";
const LOST = "Lost touch with the server: the calls go on, and this catches up when it answers.";

export interface CallsHere {
  calls: Calls;
  /** What couldn't be done, in the server's words; '' when nothing went wrong. */
  problem: string;
  /** Sends the calls in their order, stopping at the first that's refused; the numbers of the ones sent. */
  send: (asked: InvokeAsked[]) => Promise<number[]>;
  takeBack: (number: number) => void;
  clear: () => void;
}

function wordsOf(problem: unknown): string {
  return problem instanceof Error ? problem.message : String(problem);
}

export function useCalls(name: string): CallsHere {
  const [calls, setCalls] = useState<Calls>(NO_CALLS);
  const [problem, setProblem] = useState("");
  const [asks, setAsks] = useState(0);
  const latest = useRef(calls);
  useAllFollowedHere(calls.list.filter((call) => !call.dry_run).map((call) => NOTICE_PREFIX + call.job));

  const take = (look: CallsLook) => {
    latest.current = afterLook(latest.current, look, Date.now());
    setCalls(latest.current);
  };

  useEffect(() => {
    let isGone = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const look = async () => {
      let wait = LOOK_EVERY_MS;
      try {
        const found = await lookAtCalls(name, latest.current.board, latest.current.version);
        if (isGone) return;
        take(found);
        setProblem((said) => (said === LOST ? "" : said));
      } catch {
        if (isGone) return;
        setProblem(LOST);
        wait = LOOK_AGAIN_MS;
      }
      const isWaiting = latest.current.isWatched || latest.current.list.some(isUnanswered);
      if (isWaiting || wait === LOOK_AGAIN_MS) timer = setTimeout(look, wait);
    };
    look();
    return () => {
      isGone = true;
      clearTimeout(timer);
    };
  }, [name, asks]);

  const doing = async (work: () => Promise<unknown>) => {
    setProblem("");
    try {
      await work();
    } catch (failure) {
      setProblem(wordsOf(failure));
    }
    setAsks((count) => count + 1);
  };
  return {
    calls,
    problem,
    send: async (asked) => {
      const sent: number[] = [];
      await doing(async () => {
        for (const each of asked) sent.push(await sendCall(name, each));
      });
      return sent;
    },
    takeBack: (number) => doing(async () => take(await takeBackCall(name, number))),
    clear: () => doing(async () => take(await clearCalls(name))),
  };
}
