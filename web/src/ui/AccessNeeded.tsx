/**
 * What the page shows when AWS says "not allowed": the permission that's missing and who needs it, then the policy to
 * add, for just this or for everything the service's pages read, to copy as it is or as a message to an admin.
 */

import { RotateCw } from "lucide-preact";
import { useState } from "preact/hooks";
import type { Service } from "../api/types";
import { CopyButton } from "../blocks/actions";
import { homeOf } from "../lib/bedrock";
import { blockerWords, type Denied, requestText, servicePolicy, smallestPolicy } from "../lib/denied";
import { catalog, currentRoute } from "../state";
import { JsonText } from "./Coloured";
import { Icon } from "./Icon";
import { B_FOLD, B_PRE, GHOST, QUIET, SEG } from "./look";
import { LiveNim } from "./nim/LiveNim";

const NIM_SIZE = 76;

const PANEL = [
  "aa-access tw:flex tw:items-start tw:gap-5 tw:my-3 tw:py-4 tw:px-4.5 tw:max-w-[760px] tw:text-left",
  "tw:border tw:border-line tw:rounded-xl tw:bg-surface tw:text-ink tw:text-[.9rem]",
].join(" ");
const POLICY = `${B_PRE} tw:[&_pre]:max-h-[260px] tw:[&_pre]:overflow-y-auto tw:[&_pre]:text-[.8rem]`;
const CODE = "tw:font-semibold tw:[overflow-wrap:anywhere]";

/** The service whose page this is, for the permissions its pages read with; none on Home or the agent's page. */
function pageService(): Service | undefined {
  const key = homeOf(currentRoute().service);
  return catalog.value?.services.find((service) => service.key === key);
}

/** What to do with the policy: with a denial in the way, adding it is only the second step. */
function addWords(denied: Denied): string {
  const target = denied.who ? ` to ${denied.who}` : "";
  return denied.isExplicit
    ? `If it's still refused after that, add this IAM policy${target}:`
    : `Add this IAM policy${target}:`;
}

/** Who may not do what, in a sentence. */
function Refused({ denied }: { denied: Denied }) {
  const who = denied.who || "your AWS role";
  return (
    <p class="tw:m-0">
      {`${who.charAt(0).toUpperCase()}${who.slice(1)} isn't allowed `}
      <code class={CODE}>{denied.action}</code>
      {denied.resource === "*" ? null : (
        <>
          {" on "}
          <code class="tw:[overflow-wrap:anywhere]">{denied.resource}</code>
        </>
      )}
      .
    </p>
  );
}

function Choice({ label, isOn, onPick }: { label: string; isOn: boolean; onPick: () => void }) {
  return (
    <button type="button" class={isOn ? "aa-on" : ""} aria-pressed={isOn} onClick={onPick}>
      {label}
    </button>
  );
}

/** The panel for one refusal; `isSmall`, in a side panel, leaves Nim out. */
export function AccessNeeded({ denied, words, isSmall }: { denied: Denied; words: string; isSmall?: boolean }) {
  const [isWhole, setIsWhole] = useState(false);
  const service = pageService();
  const permissions = service?.permissions ?? [];
  const policy = isWhole ? servicePolicy(denied, permissions) : smallestPolicy(denied);
  const blocked = blockerWords(denied);
  return (
    <section class={isSmall ? PANEL : `aa-trouble ${PANEL}`} role="alert">
      {isSmall ? null : <LiveNim mood="locked" size={NIM_SIZE} />}
      <div class="tw:flex-1 tw:min-w-0 tw:flex tw:flex-col tw:gap-2.5">
        <h3 class="tw:m-0 tw:text-[1.02rem] tw:font-semibold">
          {denied.doing ? `${denied.doing}: a permission is missing` : "A permission is missing"}
        </h3>
        <Refused denied={denied} />
        {blocked ? <p class="aa-access-blocked aa-bad tw:m-0">{blocked}</p> : null}
        <div class="tw:flex tw:flex-wrap tw:items-center tw:gap-2">
          <span>{addWords(denied)}</span>
          {service && permissions.length ? (
            <fieldset class={`${SEG} tw:ml-auto`} aria-label="How much to allow">
              <Choice label="Just this" isOn={!isWhole} onPick={() => setIsWhole(false)} />
              <Choice label={`Everything for ${service.title}`} isOn={isWhole} onPick={() => setIsWhole(true)} />
            </fieldset>
          ) : null}
        </div>
        <div class={POLICY}>
          <pre>
            <JsonText text={policy} />
          </pre>
        </div>
        <div class="tw:flex tw:flex-wrap tw:items-center tw:gap-2">
          <CopyButton text={policy} label="Copy policy" />
          <CopyButton text={requestText(denied, policy)} label="Copy a message for your admin" />
          <button type="button" class={GHOST} onClick={() => location.reload()}>
            <Icon of={RotateCw} />
            Try again
          </button>
          <span class={QUIET}>A new permission can take a minute to work.</span>
        </div>
        <details class={B_FOLD}>
          <summary>The full error</summary>
          <p class="tw:m-0 tw:[overflow-wrap:anywhere]">{words}</p>
        </details>
      </div>
    </section>
  );
}
