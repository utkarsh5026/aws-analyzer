/** What keeps the parts of a Step Functions page telling of the same moment (lib/freshness.ts). */

import { useEffect, useLayoutEffect, useRef } from "preact/hooks";
import type { ExecutionView, PageExecution } from "../../api/stepfunctions";
import { disagreement, isOld, STEPFUNCTIONS_READS } from "../../lib/freshness";
import { readAfresh } from "../useRead";

const settled = new Set<string>();

/**
 * Reads the page again, every part of it, when it's shown (opened, moved to another tab in `place`, or its browser tab
 * looked at again) and what it shows is old. It's a layout effect so a part drawn for the first time asks once.
 */
export function useUpToDate(readAt: string | undefined, place: string): void {
  const latest = useRef(readAt);
  latest.current = readAt;
  const check = () => {
    if (latest.current && isOld(latest.current, Date.now())) readAfresh(STEPFUNCTIONS_READS);
  };

  useLayoutEffect(check, [place]);

  useEffect(() => {
    const onLook = () => {
      if (document.visibilityState === "visible") check();
    };
    document.addEventListener("visibilitychange", onLook);
    return () => document.removeEventListener("visibilitychange", onLook);
  }, []);
}

/** Reads everything again, once, when the list and the execution opened from it tell of different moments. */
export function useAgreement(listed: PageExecution, view: ExecutionView | null): void {
  const differs = disagreement(listed, view?.execution);
  useEffect(() => {
    if (!differs || settled.has(differs)) return;
    settled.add(differs);
    readAfresh(STEPFUNCTIONS_READS);
  }, [differs]);
}

/** Reads an execution again when it's opened and was still running when it was last read. */
export function useStillRunning(address: string, view: ExecutionView | null): void {
  useLayoutEffect(() => {
    if (view?.execution.status === "RUNNING") readAfresh(address);
  }, [address]);
}
