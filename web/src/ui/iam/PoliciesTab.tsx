/** The Policies tab: each policy on the role as it's written, folded under its name, with whose it is. */

import type { RolePage, RolePolicy } from "../../api/iam";
import { CopyButton } from "../../blocks/actions";
import { policyKindWords } from "../../lib/iam";
import { JsonText } from "../Coloured";
import { B_NOTE, OV_PANEL } from "../look";

const SUMMARY = [
  "tw:flex tw:items-center tw:gap-3 tw:cursor-pointer tw:text-[.92rem] tw:[&_code]:font-semibold",
  "tw:[&_small]:text-muted tw:[&_small]:text-[.8rem]",
].join(" ");
const PRE = [
  "tw:mt-2.5 tw:mb-0 tw:max-h-[60vh] tw:overflow-auto tw:p-3 tw:rounded-lg tw:border tw:border-line tw:bg-paper",
  "tw:text-[.8rem] tw:leading-[1.6] tw:whitespace-pre-wrap tw:[overflow-wrap:anywhere]",
].join(" ");

function Policy({ policy, isOpen }: { policy: RolePolicy; isOpen: boolean }) {
  const text = policy.document ? JSON.stringify(policy.document, null, 2) : "";
  return (
    <details class={`${OV_PANEL} aa-iam-policy`} open={isOpen}>
      <summary class={SUMMARY}>
        <code>{policy.name}</code>
        <small>{policyKindWords(policy.kind)}</small>
      </summary>
      {policy.arn ? <p class="tw:mt-2 tw:mb-0 tw:text-[.78rem] tw:text-muted">{policy.arn}</p> : null}
      {text ? (
        <>
          <pre class={PRE}>
            <JsonText text={text} />
          </pre>
          <div class="tw:mt-2">
            <CopyButton text={text} />
          </div>
        </>
      ) : (
        <p class="tw:mb-0 tw:text-muted">Its text couldn't be read.</p>
      )}
    </details>
  );
}

export function PoliciesTab({ page }: { page: RolePage }) {
  if (!page.policies.length) return <p class={B_NOTE}>No policy is attached to it, so it can't do anything.</p>;
  return (
    <div class="tw:flex tw:flex-col tw:gap-3">
      {page.policies.map((policy, index) => (
        <Policy key={`${policy.name}-${policy.arn}`} policy={policy} isOpen={index === 0} />
      ))}
    </div>
  );
}
