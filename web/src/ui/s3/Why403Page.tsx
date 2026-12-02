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
import { useRead } from "../useRead";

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
    <form class="aa-plan-form" onSubmit={go}>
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
      <label class="aa-plan-narrow">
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
      <button class="aa-run" type="submit">
        Check
      </button>
    </form>
  );
}

function Check({ check, isCause }: { check: AccessCheck; isCause: boolean }) {
  return (
    <li class={`aa-why-step aa-why-${check.state}${isCause ? " aa-why-cause" : ""}`}>
      <span class="aa-why-dot" aria-hidden="true">
        {check.step}
      </span>
      <div>
        <strong>{check.title}</strong>
        <p>{check.says}</p>
        {check.fix ? <p class="aa-why-fix">{check.fix}</p> : null}
        {check.fix_code ? (
          <div class="aa-b-pre">
            <CopyButton text={check.fix_code} />
            <pre>{check.fix_code}</pre>
          </div>
        ) : null}
      </div>
      <span class="aa-why-state">{STATE_WORDS[check.state]}</span>
    </li>
  );
}

function Verdict({ page }: { page: AccessPage }) {
  const tone = page.is_allowed ? "aa-why-ok" : page.cause ? "aa-why-found" : "aa-why-open";
  const label = page.is_allowed ? "Not refused" : page.cause ? `Found it · check ${page.cause} of 6` : "Not found yet";
  return (
    <section class={`aa-why-verdict ${tone}`} aria-live="polite">
      <span class="aa-why-label">{label}</span>
      <h2>{page.verdict}</h2>
      <p class="aa-plan-note">
        {page.principal_name} wanting to {page.action_words}: <code>{page.uri}</code>
      </p>
    </section>
  );
}

function Report({ page }: { page: AccessPage }) {
  return (
    <>
      <Verdict page={page} />
      <ol class="aa-why-steps">
        {page.checks.map((check) => (
          <Check key={check.step} check={check} isCause={check.step === page.cause} />
        ))}
      </ol>
      <p class="aa-plan-note">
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
    <div class="aa-plan">
      <div class="aa-head">
        <h1>Why 403?</h1>
        <p class="aa-plan-note">
          S3's Access Denied can come from a dozen places. Six checks, in the order that finds the cause soonest.
        </p>
      </div>
      <Ask key={JSON.stringify(args)} args={args} />
      {read.reading ? <p class="aa-loading">Checking who you are, the bucket, its policies and the key…</p> : null}
      {read.error ? <p class="aa-b-note aa-b-warn">{read.error}</p> : null}
      {read.data ? <Report page={read.data} /> : null}
    </div>
  );
}
