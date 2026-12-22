/**
 * Why 403? (`#/s3/why403?uri=...&action=...&principal=...&run=1`): what failed, doing what, as whom, then the
 * verdict and the six checks from GET /api/s3/why403, each passed, failed (the cause, with what to change and the
 * policy to add), couldn't tell or not needed. As you, the request is tried once (one byte, or one key); an upload is
 * never tried. Every check only reads.
 */

import { useState } from "preact/hooks";
import type { AccessCheck, AccessPage } from "../../api/s3plans";
import { why403Address } from "../../api/s3plans";
import type { Service } from "../../api/types";
import { CopyButton } from "../../blocks/actions";
import { why403Page } from "../../lib/bucketPages";
import { unreadWords } from "../../lib/s3Plans";
import { B_NOTE, B_PRE, HEAD, PLAN, PLAN_NOTE, RUN } from "../look";
import { Waiting } from "../scenes/Scene";
import { useRead } from "../useRead";

const PLAN_FORM = [
  "aa-plan-form tw:flex tw:flex-wrap tw:items-end tw:gap-3 tw:py-3.5 tw:px-4 tw:border tw:border-line",
  "tw:rounded-xl tw:bg-surface tw:[&_label]:flex tw:[&_label]:flex-col tw:[&_label]:gap-1",
  "tw:[&_label]:[flex:1_1_260px] tw:[&_label]:min-w-0 tw:[&_label]:text-[.8rem] tw:[&_label]:text-muted",
  "tw:[&_:is(input,select)]:py-[7px] tw:[&_:is(input,select)]:px-2.5 tw:[&_:is(input,select)]:border",
  "tw:[&_:is(input,select)]:border-line-2 tw:[&:is(html_*)_:is(input,select)]:rounded-lg",
  "tw:[&_:is(input,select)]:bg-page tw:[&:is(html_*)_:is(input,select)]:text-ink",
  "tw:[&:is(html_*)_:is(input,select)]:[font:.9rem_var(--mono)] tw:[&_:is(input,select)]:min-w-0",
].join(" ");
const WHY_STEP = [
  "aa-why-step tw:grid tw:grid-cols-[30px_minmax(0,1fr)_auto] tw:gap-3 tw:py-3 tw:px-4 tw:border-b",
  "tw:border-b-line tw:[align-items:start] tw:last:border-b-0 tw:[&_p]:mt-0.5 tw:[&_p]:mx-0",
  "tw:[&_p]:mb-0 tw:[&_p]:text-[.9rem] tw:[&_p]:text-muted",
].join(" ");
const WHY_DOT = [
  "aa-why-dot tw:w-6.5 tw:h-6.5 tw:rounded-[50%] tw:flex tw:items-center tw:justify-center",
  "tw:text-[.8rem] tw:font-semibold tw:bg-paper-2 tw:text-muted tw:[.aa-why-passed_&]:text-ok",
  "tw:[.aa-why-failed_&]:bg-bad tw:[.aa-why-failed_&]:text-surface",
].join(" ");
const WHY_STATE = [
  "aa-why-state tw:text-[.82rem] tw:text-muted tw:whitespace-nowrap tw:[.aa-why-passed_&]:text-ok",
  "tw:[.aa-why-failed_&]:text-bad tw:[.aa-why-failed_&]:font-semibold tw:[.aa-why-unknown_&]:text-warn",
].join(" ");
const WHY_VERDICT = [
  "aa-why-verdict tw:py-4 tw:px-4.5 tw:rounded-xl tw:border tw:border-line tw:bg-surface tw:[&_h2]:mt-1",
  "tw:[&_h2]:mx-0 tw:[&_h2]:mb-1.5 tw:[&_h2]:text-[1.2rem] tw:[&_h2]:font-semibold",
  "tw:[&_h2]:leading-[1.4]",
].join(" ");
const WHY_LABEL = [
  "aa-why-label tw:text-[.75rem] tw:font-semibold tw:[letter-spacing:.05em] tw:uppercase tw:text-muted",
  "tw:[.aa-why-found_&]:text-bad tw:[.aa-why-ok_&]:text-ok",
].join(" ");
const WHY_STEPS = [
  "aa-why-steps tw:list-none tw:m-0 tw:p-0 tw:border tw:border-line tw:rounded-xl tw:bg-surface",
  "tw:overflow-hidden",
].join(" ");

const ACTIONS: [string, string][] = [
  ["s3:GetObject", "GetObject (download)"],
  ["s3:ListBucket", "ListBucket (list a folder)"],
  ["s3:PutObject", "PutObject (upload)"],
];
const STATE_WORDS: Record<AccessCheck["state"], string> = {
  passed: "Passed",
  failed: "The cause",
  unknown: "Couldn't tell",
  skipped: "Not needed",
};

function Ask({ args }: { args: Record<string, string> }) {
  const [uri, setUri] = useState(args.uri ?? "");
  const [action, setAction] = useState(args.action ?? "s3:GetObject");
  const [principal, setPrincipal] = useState(args.principal ?? "");
  const go = (event: Event) => {
    event.preventDefault();
    location.hash = why403Page(uri.trim(), { action, principal: principal.trim(), run: "1" });
  };
  return (
    <form class={PLAN_FORM} onSubmit={go}>
      <label>
        What failed
        <input
          type="text"
          value={uri}
          placeholder="s3://bucket/path/file.csv"
          onInput={(e) => setUri(e.currentTarget.value)}
          required
        />
      </label>
      <label class="aa-plan-narrow tw:[.aa-plan-form_&:is(label)]:[flex:0_1_200px]">
        Doing
        <select value={action} onChange={(e) => setAction(e.currentTarget.value)}>
          {ACTIONS.map(([value, words]) => (
            <option key={value} value={value}>
              {words}
            </option>
          ))}
        </select>
      </label>
      <label>
        As (blank: you)
        <input
          type="text"
          value={principal}
          placeholder="arn:aws:iam::123456789012:role/etl"
          onInput={(e) => setPrincipal(e.currentTarget.value)}
        />
      </label>
      <button class={RUN} type="submit">
        Check
      </button>
    </form>
  );
}

function Check({ check, isCause }: { check: AccessCheck; isCause: boolean }) {
  return (
    <li class={`${WHY_STEP} aa-why-${check.state}${isCause ? " aa-why-cause tw:bg-bad-soft" : ""}`}>
      <span class={WHY_DOT} aria-hidden="true">
        {check.step}
      </span>
      <div>
        <strong>{check.title}</strong>
        <p>{check.says}</p>
        {check.fix ? <p class="aa-why-fix tw:[.aa-why-step_&]:text-ink">{check.fix}</p> : null}
        {check.fix_code ? (
          <div class={B_PRE}>
            <CopyButton text={check.fix_code} />
            <pre>{check.fix_code}</pre>
          </div>
        ) : null}
      </div>
      <span class={WHY_STATE}>{STATE_WORDS[check.state]}</span>
    </li>
  );
}

function Verdict({ page }: { page: AccessPage }) {
  const tone = page.is_allowed
    ? "aa-why-ok"
    : page.cause
      ? "aa-why-found tw:[&]:border-bad tw:[&]:bg-bad-soft"
      : "aa-why-open";
  const label = page.is_allowed ? "Not refused" : page.cause ? `Found it · check ${page.cause} of 6` : "Not found yet";
  return (
    <section class={`${WHY_VERDICT} ${tone}`} aria-live="polite">
      <span class={WHY_LABEL}>{label}</span>
      <h2>{page.verdict}</h2>
      <p class={PLAN_NOTE}>
        {page.principal_name} wanting to {page.action_words}: <code>{page.uri}</code>
      </p>
    </section>
  );
}

function Report({ page }: { page: AccessPage }) {
  return (
    <>
      <Verdict page={page} />
      <ol class={WHY_STEPS}>
        {page.checks.map((check) => (
          <Check key={check.step} check={check} isCause={check.step === page.cause} />
        ))}
      </ol>
      <p class={PLAN_NOTE}>
        Every check only reads: STS, S3's settings, IAM's policy simulator and the KMS key's policy.
        {unreadWords(page.errors)}
      </p>
    </>
  );
}

export function Why403Page({ args }: { service: Service; args: Record<string, string> }) {
  const shouldRun = args.run === "1" && Boolean(args.uri);
  const address = shouldRun ? why403Address(args.uri ?? "", args.action ?? "s3:GetObject", args.principal ?? "") : null;
  const read = useRead<AccessPage>(address);
  return (
    <div class={PLAN}>
      <div class={HEAD}>
        <h1>Why 403?</h1>
        <p class={PLAN_NOTE}>
          S3's Access Denied can come from a dozen places. Six checks, in the order that finds the cause soonest.
        </p>
      </div>
      <Ask key={JSON.stringify(args)} args={args} />
      {read.reading ? (
        <Waiting service="s3">Checking who you are, the bucket, its policies and the key…</Waiting>
      ) : null}
      {read.error ? <p class={`${B_NOTE} aa-b-warn`}>{read.error}</p> : null}
      {read.data ? <Report page={read.data} /> : null}
    </div>
  );
}
