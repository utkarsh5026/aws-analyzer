/**
 * What's at the path typed, and what sending the files there would do, asked of the server a pause after the last
 * change; an answer to an earlier question is dropped.
 */

import { useEffect, useState } from "preact/hooks";
import { type ArrivalPlan, checkDestination, type Destination } from "../../../api/s3arrivals";

const TYPING_PAUSE_MS = 350;

export interface Checked {
  /** The path the answer is about: another text in the box means it's being checked. */
  text: string;
  found: Destination | null;
  problem: string;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function useDestination(text: string, again: number): { checked: Checked; isChecking: boolean } {
  const [checked, setChecked] = useState<Checked>({ text: "\0", found: null, problem: "" });
  useEffect(() => {
    let isCurrent = true;
    const say = (found: Destination | null, problem: string) => isCurrent && setChecked({ text, found, problem });
    const timer = setTimeout(
      () =>
        checkDestination(text).then(
          (found) => say(found, ""),
          (error) => say(null, messageOf(error)),
        ),
      checked.found ? TYPING_PAUSE_MS : 0,
    );
    return () => {
      isCurrent = false;
      clearTimeout(timer);
    };
  }, [text, again]);
  return { checked, isChecking: checked.text !== text };
}

/** Whether files can go to a place like this one. */
export function canTake(found: Destination | null): found is Destination {
  return found?.state === "exists" || found?.state === "new";
}

export interface Planned {
  plan: ArrivalPlan | null;
  problem: string;
  isPlanning: boolean;
}

/** The plan for `key` (what's sent and where, '' for nothing yet), which `ask` gets. */
export function usePlan(key: string, ask: () => Promise<ArrivalPlan>): Planned {
  const [answer, setAnswer] = useState<{ key: string; plan: ArrivalPlan | null; problem: string }>({
    key: "",
    plan: null,
    problem: "",
  });
  useEffect(() => {
    if (!key) return;
    let isCurrent = true;
    ask().then(
      (plan) => isCurrent && setAnswer({ key, plan, problem: "" }),
      (error) => isCurrent && setAnswer({ key, plan: null, problem: messageOf(error) }),
    );
    return () => {
      isCurrent = false;
    };
  }, [key]);
  if (!key) return { plan: null, problem: "", isPlanning: false };
  if (answer.key !== key) return { plan: null, problem: "", isPlanning: true };
  return { plan: answer.plan, problem: answer.problem, isPlanning: false };
}
