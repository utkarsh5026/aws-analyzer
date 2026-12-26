/**
 * The Can it do this? tab (`tab=check&actions=s3:PutObject&resource=arn:...`): an action and what it's on, or a whole
 * AccessDenied error pasted in, answered by IAM's policy simulator (GET /api/iam/check): allowed or not, which policy
 * decides, and the policy that would allow it with the command that adds it, to copy. Nothing is tried for real.
 */

import { Check, CircleHelp, type LucideIcon, X } from "lucide-preact";
import { useLayoutEffect, useState } from "preact/hooks";
import type { ActionCheck, RoleCheck, RolePage } from "../../api/iam";
import { checkAddress, checkPage, readRefusal, suggestedChecks } from "../../lib/iam";
import { CodeCard } from "../CodeCard";
import { Icon } from "../Icon";
import { B_NOTE, CHIP, OV_ENTER, OV_PANEL, QUIET, RUN } from "../look";
import { Trouble } from "../nim/Said";
import { Waiting } from "../scenes/Scene";
import { useRead } from "../useRead";

const FORM = [
  `aa-iam-check-form ${OV_PANEL} tw:flex tw:flex-wrap tw:items-end tw:gap-3 tw:[&_label]:flex tw:[&_label]:flex-col`,
  "tw:[&_label]:gap-1 tw:[&_label]:min-w-0 tw:[&_label]:text-[.8rem] tw:[&_label]:text-muted",
  "tw:[&_input]:py-[7px] tw:[&_input]:px-2.5 tw:[&_input]:border tw:[&_input]:border-line-2 tw:[&_input]:bg-page",
  "tw:[&:is(html_*)_input]:rounded-lg tw:[&:is(html_*)_input]:text-ink tw:[&:is(html_*)_input]:[font:.88rem_var(--mono)]",
].join(" ");
const ANSWER = [
  `aa-iam-answer ${OV_PANEL} tw:grid tw:grid-cols-[auto_minmax(0,1fr)] tw:gap-3 tw:items-start`,
  "tw:[&.aa-denied]:border-bad tw:[&.aa-denied]:bg-bad-soft tw:[&.aa-unknown]:border-warn-ring",
].join(" ");

const DECISIONS: Record<string, { icon: LucideIcon; words: string; look: string }> = {
  allowed: { icon: Check, words: "Yes, it may", look: "tw:text-ok" },
  denied: { icon: X, words: "No, it may not", look: "tw:text-bad" },
};
const UNSURE = { icon: CircleHelp, words: "It depends", look: "tw:text-warn" };

function Answer({ check, step }: { check: ActionCheck; step: number }) {
  const { icon, words, look } = DECISIONS[check.decision] ?? UNSURE;
  return (
    <li class={`${ANSWER} aa-${check.decision} ${OV_ENTER}`} style={{ "--aa-step": step }}>
      <span class={look}>
        <Icon of={icon} size={20} />
      </span>
      <div class="tw:min-w-0">
        <h2 class="tw:m-0 tw:text-[1rem] tw:font-semibold">
          <span class={look}>{words}</span> <code class="tw:text-[.88rem]">{check.action}</code>
        </h2>
        <p class="tw:mt-1 tw:mb-0 tw:text-[.88rem] tw:[overflow-wrap:anywhere]">{check.why}</p>
      </div>
    </li>
  );
}

function Fix({ answer }: { answer: RoleCheck }) {
  if (!answer.policy) return null;
  return (
    <section class={`${OV_PANEL} aa-iam-fix`} aria-label="To allow it">
      <h2 class="tw:mt-0 tw:mb-1 tw:text-[.95rem] tw:font-semibold">To allow it, and nothing else</h2>
      <p class={`${QUIET} tw:mt-0`}>This policy on the role would do. The command adds it; nothing here runs it.</p>
      <div class="tw:flex tw:flex-col tw:gap-3">
        <CodeCard code={answer.policy} language="json" />
        <CodeCard code={answer.command} language="shell" />
      </div>
    </section>
  );
}

function Suggestions({ page }: { page: RolePage }) {
  const suggested = suggestedChecks(page);
  if (!suggested.length) return null;
  return (
    <div class="aa-iam-suggested tw:flex tw:flex-wrap tw:items-center tw:gap-2">
      <span class={QUIET}>From its policies:</span>
      {suggested.map(({ action, resource }) => (
        <a
          key={action}
          class={`${CHIP} tw:no-underline tw:text-ink!`}
          href={checkPage(page.role.name, action, resource)}
        >
          {action}
        </a>
      ))}
    </div>
  );
}

interface AskProps {
  page: RolePage;
  actions: string;
  resource: string;
}

/**
 * The two boxes. An AccessDenied error pasted in the first fills both, from what it says. The address fills them before
 * the page is painted (a layout effect), so it never wipes what was typed as soon as they showed.
 */
function Ask({ page, actions, resource }: AskProps) {
  const [typed, setTyped] = useState({ actions, resource });
  const [about, setAbout] = useState("");
  useLayoutEffect(() => setTyped({ actions, resource }), [actions, resource]);
  const typeActions = (text: string) => {
    const refused = readRefusal(text);
    if (!refused) {
      setTyped({ ...typed, actions: text });
      return;
    }
    setTyped({ actions: refused.action, resource: refused.resource });
    setAbout(refused.role && refused.role !== page.role.name ? refused.role : "");
  };
  const go = (event: Event) => {
    event.preventDefault();
    location.hash = checkPage(page.role.name, typed.actions.trim(), typed.resource.trim());
  };
  return (
    <>
      <form class={FORM} onSubmit={go}>
        <label class="tw:[flex:1_1_260px]">
          What it should do, or the error it got
          <input
            type="text"
            value={typed.actions}
            spellcheck={false}
            required
            placeholder="s3:PutObject, or paste the AccessDenied"
            onInput={(event) => typeActions(event.currentTarget.value)}
          />
        </label>
        <label class="tw:[flex:2_1_340px]">
          To what (blank: anything)
          <input
            type="text"
            value={typed.resource}
            spellcheck={false}
            placeholder="an ARN, or s3://bucket/path/file.csv"
            onInput={(event) => setTyped({ ...typed, resource: event.currentTarget.value })}
          />
        </label>
        <button class={RUN} type="submit">
          Ask IAM
        </button>
      </form>
      {about ? (
        <p class={`${B_NOTE} aa-b-warn`}>
          {"That error is about another role: "}
          <a href={checkPage(about, typed.actions, typed.resource)}>{`ask about ${about}`}</a>
        </p>
      ) : null}
    </>
  );
}

export function CheckTab({ page, args }: { page: RolePage; args: Record<string, string> }) {
  const { actions = "", resource = "" } = args;
  const read = useRead<RoleCheck>(actions ? checkAddress(page.role.name, actions, resource) : null);
  return (
    <>
      <Ask page={page} actions={actions} resource={resource} />
      <Suggestions page={page} />
      {read.error ? <Trouble>{read.error}</Trouble> : null}
      {read.reading ? <Waiting service="iam">Asking IAM's policy simulator…</Waiting> : null}
      {read.data ? (
        <>
          <ul class="tw:flex tw:flex-col tw:gap-3 tw:m-0 tw:p-0 tw:list-none" aria-label="IAM's answer">
            {read.data.checks.map((check, index) => (
              <Answer key={check.action} check={check} step={index} />
            ))}
          </ul>
          <Fix answer={read.data} />
          <p class={`${QUIET} tw:m-0`}>{read.data.note}</p>
        </>
      ) : null}
    </>
  );
}
