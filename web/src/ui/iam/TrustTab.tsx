/**
 * The Who can use it tab: each service, account, person or sign-in the trust policy lets in, in words, with what it has
 * to prove and what that means, then the policy as written.
 */

import { Lock, LockOpen } from "lucide-preact";
import type { RolePage, Trusted } from "../../api/iam";
import { CopyButton } from "../../blocks/actions";
import { arnPage } from "../../lib/links";
import { JsonText } from "../Coloured";
import { Icon } from "../Icon";
import { OV_ENTER, OV_PANEL, OV_PANEL_HEAD } from "../look";
import { WhoMark } from "./marks";

const CARD = [
  `aa-iam-trusted ${OV_PANEL} tw:grid tw:grid-cols-[38px_minmax(0,1fr)] tw:gap-3.5 tw:[&.aa-tone-bad]:border-bad tw:[&.aa-tone-bad]:bg-bad-soft`,
  "tw:[&.aa-tone-warn]:border-warn-ring tw:[&.aa-tone-warn]:bg-warn-soft",
].join(" ");
const PRE = [
  "tw:m-0 tw:max-h-[60vh] tw:overflow-auto tw:p-3 tw:rounded-lg tw:border tw:border-line tw:bg-paper tw:text-[.8rem]",
  "tw:leading-[1.6] tw:whitespace-pre-wrap tw:[overflow-wrap:anywhere]",
].join(" ");

function startUpper(words: string): string {
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function Card({ trusted, account, step }: { trusted: Trusted; account: string; step: number }) {
  const href = arnPage(trusted.name, { region: "", account });
  return (
    <li class={`${CARD}${trusted.tone ? ` aa-tone-${trusted.tone}` : ""} ${OV_ENTER}`} style={{ "--aa-step": step }}>
      <WhoMark trusted={trusted} size={38} />
      <div class="tw:min-w-0">
        <h2 class="tw:m-0 tw:text-[1.02rem] tw:font-semibold">{startUpper(trusted.words)}</h2>
        {trusted.means ? <p class="tw:mt-0.5 tw:mb-0 tw:text-[.88rem]">{trusted.means}</p> : null}
        <p class="tw:flex tw:items-center tw:gap-1.5 tw:mt-3 tw:mb-0 tw:text-[.8rem] tw:font-semibold">
          <Icon of={trusted.only.length ? Lock : LockOpen} size={13} />
          {trusted.only.length ? "Only" : "No conditions on it"}
        </p>
        <ul class="tw:m-0 tw:p-0 tw:list-none tw:text-[.86rem]">
          {trusted.only.map((condition) => (
            <li key={condition} class="tw:mt-1 tw:[overflow-wrap:anywhere]">
              {condition}
            </li>
          ))}
        </ul>
        <code class="tw:block tw:mt-3 tw:text-[.76rem] tw:text-muted tw:[overflow-wrap:anywhere]">
          {href ? <a href={href}>{trusted.name}</a> : trusted.name}
        </code>
      </div>
    </li>
  );
}

export function TrustTab({ page }: { page: RolePage }) {
  const account = page.role.arn.split(":")[4] ?? "";
  return (
    <div class="tw:grid tw:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] tw:gap-4.5 tw:items-start">
      <div class="tw:min-w-0">
        <ul class="tw:flex tw:flex-col tw:gap-3 tw:m-0 tw:p-0 tw:list-none">
          {page.trusted.map((trusted, index) => (
            <Card key={`${trusted.name}-${index}`} trusted={trusted} account={account} step={index} />
          ))}
        </ul>
        {page.trusted.length ? null : <p class="tw:m-0">Its trust policy lets nobody in, so nothing can use it.</p>}
      </div>
      <section class={`${OV_PANEL} aa-iam-trust tw:min-w-0`} aria-label="Its trust policy">
        <div class={OV_PANEL_HEAD}>
          <h2>Its trust policy, as written</h2>
          <CopyButton text={JSON.stringify(page.trust_document, null, 2)} />
        </div>
        <pre class={PRE}>
          <JsonText text={JSON.stringify(page.trust_document, null, 2)} />
        </pre>
      </section>
    </div>
  );
}
