/**
 * The check before a job that changes something: whether the role has every permission it needs, with the ones that are
 * missing, why, and the policy to ask for. One line when all is well, folded open to the list.
 */

import { CircleAlert, CircleCheck, CircleHelp, CircleX, RotateCw } from "lucide-preact";
import type { PermissionCheck, Preflight } from "../api/preflight";
import { CopyButton } from "../blocks/actions";
import { adminMessage, checkHeadline, checkMeaning, sorted } from "../lib/preflight";
import { JsonText } from "./Coloured";
import { Icon } from "./Icon";
import { B_PRE, GHOST, QUIET } from "./look";

const BOX = [
  "aa-pf tw:mt-3 tw:py-2.5 tw:px-3.5 tw:border tw:border-line tw:rounded-[9px] tw:bg-surface tw:text-[.87rem]",
  "tw:[&_summary]:cursor-pointer tw:[&_h3]:m-0 tw:[&_h3]:text-[.92rem] tw:[&_h3]:font-semibold",
  "tw:[&_h3]:flex tw:[&_h3]:gap-2 tw:[&_h3]:items-start",
].join(" ");
const EDGE = { ready: "", blocked: "tw:[&]:border-bad", unsure: "tw:[&]:border-warn" };
const LIST = [
  "aa-pf-list tw:m-0 tw:mt-2 tw:p-0 tw:list-none tw:[&_li]:flex tw:[&_li]:gap-2 tw:[&_li]:py-1",
  "tw:[&_p]:m-0 tw:[&_p]:min-w-0 tw:[&_code]:font-semibold tw:[&_code]:[overflow-wrap:anywhere]",
].join(" ");
const MARK = {
  allowed: { icon: CircleCheck, tone: "tw:text-ok", words: "Allowed" },
  denied: { icon: CircleX, tone: "tw:text-bad", words: "Missing" },
  unknown: { icon: CircleHelp, tone: "tw:text-warn", words: "Not sure" },
};
const MARK_TOP = "tw:flex-none tw:mt-[3px]";

function Line({ check }: { check: PermissionCheck }) {
  const isLoss = check.decision === "denied" && !check.is_essential;
  const mark = isLoss ? { ...MARK.unknown, words: "Missing, though it may not be needed" } : MARK[check.decision];
  return (
    <li>
      <span class={`${MARK_TOP} ${mark.tone}`} role="img" aria-label={mark.words} title={mark.words}>
        <Icon of={mark.icon} alone />
      </span>
      <p>
        <code>{check.action}</code> {`to ${check.purpose}.`}
        {check.why ? <span class="tw:block tw:text-muted tw:[overflow-wrap:anywhere]">{check.why}</span> : null}
      </p>
    </li>
  );
}

function Lines({ checks }: { checks: PermissionCheck[] }) {
  return (
    <ul class={LIST}>
      {checks.map((check) => (
        <Line key={`${check.action} ${check.grant} ${check.purpose}`} check={check} />
      ))}
    </ul>
  );
}

function PolicyToAdd({ access }: { access: Preflight }) {
  if (!access.policy) return null;
  return (
    <details class="aa-pf-policy tw:mt-2" open={access.state === "blocked"}>
      <summary>{`The IAM policy to add${access.who ? ` to ${access.who}` : ""}`}</summary>
      <div class={`${B_PRE} tw:mt-1.5 tw:[&_pre]:max-h-[260px] tw:[&_pre]:overflow-y-auto tw:[&_pre]:text-[.78rem]`}>
        <pre>
          <JsonText text={access.policy} />
        </pre>
      </div>
      <div class="tw:flex tw:flex-wrap tw:gap-2 tw:mt-2">
        <CopyButton text={access.policy} label="Copy policy" />
        <CopyButton text={adminMessage(access)} label="Copy a message for your admin" />
      </div>
    </details>
  );
}

function AllWell({ access, headline }: { access: Preflight; headline: string }) {
  return (
    <details class={BOX}>
      <summary>
        <span class="tw:text-ok">
          <Icon of={CircleCheck} />
        </span>
        {headline}
      </summary>
      <Lines checks={access.checks} />
      <p class={`${QUIET} tw:[&]:mb-0`}>
        Read from the policies, without trying anything. A limit on your session or your network can still refuse.
      </p>
    </details>
  );
}

interface PermissionsCheckProps {
  access: Preflight;
  /** What the job does: 'Copy'. */
  verb: string;
  onAgain: () => void;
}

export function PermissionsCheck({ access, verb, onAgain }: PermissionsCheckProps) {
  const headline = checkHeadline(access, verb);
  if (access.state === "ready") return <AllWell access={access} headline={headline} />;
  const { open, allowed } = sorted(access);
  const isBlocked = access.state === "blocked";
  return (
    <section class={`${BOX} ${EDGE[access.state]}`} role={isBlocked ? "alert" : "status"}>
      <h3>
        <span class={`${MARK_TOP} ${isBlocked ? "tw:text-bad" : "tw:text-warn"}`}>
          <Icon of={isBlocked ? CircleX : CircleAlert} alone />
        </span>
        {headline}
      </h3>
      <p class="tw:mt-1 tw:mb-0 tw:text-muted">{checkMeaning(access)}</p>
      {access.problem ? <p class="tw:mt-1.5 tw:mb-0">{access.problem}</p> : null}
      {open.length ? <Lines checks={open} /> : null}
      <PolicyToAdd access={access} />
      {allowed.length ? (
        <details class="aa-pf-allowed tw:mt-2">
          <summary>{`${allowed.length} ${access.runs ? "it has" : "you have"}`}</summary>
          <Lines checks={allowed} />
        </details>
      ) : null}
      <div class="tw:flex tw:flex-wrap tw:items-center tw:gap-2 tw:mt-2.5">
        <button type="button" class={GHOST} onClick={onAgain}>
          <Icon of={RotateCw} />
          Check again
        </button>
        <span class={QUIET}>A new permission can take a minute to work.</span>
      </div>
    </section>
  );
}
