/**
 * The check before a single call that changes something (an invoke, an execution, a sync): whether you may make it, and
 * whether the role that then does the work may finish it, each as its own PermissionsCheck. The call waits for the
 * answer, no longer than CHECK_MOST_MS, and a refusal stops it unless the user says to try anyway.
 */

import { useEffect, useState } from "preact/hooks";
import { CHECK_MOST_MS, type JobAccess, jobAccess } from "../api/preflight";
import { GHOST, QUIET, SPIN } from "./look";
import { PermissionsCheck } from "./PermissionsCheck";

export interface JobChecking {
  access: JobAccess | null;
  isChecking: boolean;
  isBlocked: boolean;
  again: () => void;
}

/** The check at `address`, made when it's first shown and when the address changes; none for ''. */
export function useJobCheck(address: string): JobChecking {
  const [access, setAccess] = useState<JobAccess | null>(null);
  const [isChecking, setChecking] = useState(Boolean(address));
  const [times, setTimes] = useState(0);
  useEffect(() => {
    let isGone = false;
    setAccess(null);
    setChecking(Boolean(address));
    if (address) {
      jobAccess(address).then((found) => {
        if (isGone) return;
        setAccess(found);
        setChecking(false);
      });
    }
    return () => {
      isGone = true;
    };
  }, [address, times]);
  return { access, isChecking, isBlocked: access?.state === "blocked", again: () => setTimes(times + 1) };
}

/** Each side of the check; `verb` is what the job is, as 'Sync' in 'Sync not started'. */
export function JobAccessParts({ access, verb, onAgain }: { access: JobAccess; verb: string; onAgain: () => void }) {
  return (
    <div class="aa-job-check">
      {access.parts.map((part) => (
        <PermissionsCheck key={part.runs} access={part} verb={verb} onAgain={onAgain} />
      ))}
    </div>
  );
}

export function JobCheck({ checking, verb }: { checking: JobChecking; verb: string }) {
  if (checking.access) return <JobAccessParts access={checking.access} verb={verb} onAgain={checking.again} />;
  if (!checking.isChecking) return null;
  return (
    <p class={QUIET} role="status" title={`It waits ${CHECK_MOST_MS / 1000} s at most`}>
      <span class={`${SPIN} tw:mr-1.5 tw:align-[-2px]`} aria-hidden="true" />
      Checking its permissions first…
    </p>
  );
}

/** Beside a button a refusal has stopped: the check reads policies, and can be wrong. */
export function TryAnyway({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      class={`${GHOST} aa-try-anyway`}
      title="The check reads policies and can be wrong: AWS has the last word."
      onClick={onClick}
    >
      Try anyway
    </button>
  );
}
