/**
 * A bucket's Empty plan tab, drawn from GET /api/s3/buckets/<bucket>/empty: what's in the bucket (CloudWatch's
 * count, which counts old versions too, its size and cost, unfinished uploads), the two ways to empty it with the one
 * that fits its size marked, the code or lifecycle rule for each, and what to check first. Nothing is deleted from
 * here.
 */

import type { EmptyPage } from "../../api/s3plans";
import { emptyAddress } from "../../api/s3plans";
import { CopyButton } from "../../blocks/actions";
import { Findings } from "../../blocks/Shared";
import { humanSize } from "../../lib/progress";
import { money, unreadWords } from "../../lib/s3Plans";
import { B_FOLD, B_H, B_NOTE, B_PRE, B_WRAP, PLAN, PLAN_NOTE } from "../look";
import { Waiting } from "../scenes/Scene";
import { useRead } from "../useRead";

const PLAN_CARDS = [
  "aa-plan-cards tw:grid tw:grid-cols-[repeat(auto-fit,minmax(170px,1fr))] tw:gap-2.5 tw:m-0",
  "tw:[&_div]:py-2.5 tw:[&_div]:px-3.5 tw:[&_div]:border tw:[&_div]:border-line",
  "tw:[&:is(html_*)_div]:rounded-[10px] tw:[&_div]:bg-surface tw:[&_dt]:text-muted",
  "tw:[&_dt]:text-[.78rem] tw:[&_dd]:mt-0.5 tw:[&_dd]:mx-0 tw:[&_dd]:mb-0 tw:[&_dd]:text-[1.15rem]",
  "tw:[&_dd]:font-semibold",
].join(" ");
const PLAN_WAY = [
  "aa-plan-way tw:py-3.5 tw:px-4 tw:border tw:border-line-2 tw:rounded-xl tw:bg-surface tw:flex",
  "tw:flex-col tw:gap-2 tw:min-w-0 tw:[&.aa-on]:border-2 tw:[&.aa-on]:border-accent",
  "tw:[&.aa-on]:py-[13px] tw:[&.aa-on]:px-[15px] tw:[&_p]:m-0 tw:[&_p]:text-[.9rem]",
].join(" ");
const PLAN_BADGE = [
  "aa-plan-badge tw:ml-1.5 tw:py-[1px] tw:px-2 tw:rounded-full tw:bg-accent tw:text-surface",
  "tw:text-[.72rem] tw:font-semibold tw:[vertical-align:2px]",
].join(" ");
const PLAN_TWO = [
  "aa-plan-two tw:grid tw:grid-cols-[repeat(auto-fit,minmax(320px,1fr))] tw:gap-4",
  "tw:[align-items:start]",
].join(" ");

function Code({ text }: { text: string }) {
  return (
    <div class={B_PRE}>
      <CopyButton text={text} />
      <pre class={B_WRAP}>{text}</pre>
    </div>
  );
}

function Cards({ page }: { page: EmptyPage }) {
  const plan = page.plan;
  const uploads = `${plan.uploads.toLocaleString("en-US")}${plan.uploads_cut_short ? "+" : ""}`;
  return (
    <dl class={PLAN_CARDS}>
      <div>
        <dt>Files and versions (CloudWatch, daily)</dt>
        <dd>{plan.objects === null ? "unknown" : plan.objects.toLocaleString("en-US")}</dd>
      </div>
      <div>
        <dt>Size</dt>
        <dd>{humanSize(plan.size)}</dd>
      </div>
      <div>
        <dt>Unfinished uploads</dt>
        <dd>{uploads}</dd>
      </div>
      <div>
        <dt>Storage you stop paying for</dt>
        <dd>{plan.monthly_usd === null ? "unknown" : `${money(plan.monthly_usd)}/mo`}</dd>
      </div>
    </dl>
  );
}

function DeleteNow({ page, isSuggested }: { page: EmptyPage; isSuggested: boolean }) {
  const plan = page.plan;
  return (
    <section class={`${PLAN_WAY}${isSuggested ? " aa-on" : ""}`}>
      <h3>Delete everything now {isSuggested ? <span class={PLAN_BADGE}>Suggested</span> : null}</h3>
      <p>
        List every {plan.is_versioned ? "version" : "file"} and delete them 1,000 at a time: deleting is free, and
        listing takes {page.list_requests.toLocaleString("en-US")} requests ({money(page.list_cost_usd)}). Best for up
        to 100,000 {plan.is_versioned ? "versions" : "files"}.
      </p>
      <Code text={plan.delete_code} />
      <p class={PLAN_NOTE}>Then, once it's empty:</p>
      <Code text={plan.delete_bucket_command} />
    </section>
  );
}

function LetS3({ page, isSuggested }: { page: EmptyPage; isSuggested: boolean }) {
  const plan = page.plan;
  return (
    <section class={`${PLAN_WAY}${isSuggested ? " aa-on" : ""}`}>
      <h3>Let S3 empty it {isSuggested ? <span class={PLAN_BADGE}>Suggested</span> : null}</h3>
      <p>
        A lifecycle rule expires every file{plan.is_versioned ? ", old version and delete marker" : ""} and unfinished
        upload a day on. S3 works through it in the background over a few days; expiring is free, and billing stops once
        files are marked expired.
      </p>
      <Code text={plan.lifecycle_command} />
      <details class={B_FOLD}>
        <summary>The rule as JSON</summary>
        <Code text={plan.lifecycle_json} />
      </details>
      <p class={PLAN_NOTE}>When the bucket is empty:</p>
      <Code text={plan.delete_bucket_command} />
    </section>
  );
}

function Unread({ errors }: { errors: Record<string, string> }) {
  const words = unreadWords(errors);
  return words ? <p class={`${B_NOTE} aa-b-warn`}>{`${words.trim()} The plan leaves those out.`}</p> : null;
}

function Plan({ page }: { page: EmptyPage }) {
  const plan = page.plan;
  const isDeleteNow = plan.suggested === "delete_now";
  const headline = isDeleteNow
    ? `${plan.bucket} is small enough to empty now.`
    : `${plan.bucket} is too big to empty by hand. Let S3 do it with a lifecycle rule.`;
  return (
    <>
      <h2 class="aa-plan-title tw:mt-1 tw:mx-0 tw:mb-0 tw:text-[1.2rem] tw:font-semibold tw:leading-[1.4]">
        {headline}
      </h2>
      {plan.is_versioned ? (
        <p class={PLAN_NOTE}>
          Versioning is on, so <code>aws s3 rm --recursive</code> wouldn't empty it: it only adds delete markers, and
          deleting the bucket still fails with BucketNotEmpty.
        </p>
      ) : null}
      <Cards page={page} />
      <Unread errors={plan.errors} />
      <div class={PLAN_TWO}>
        <div class="aa-plan-ways tw:flex tw:flex-col tw:gap-3 tw:min-w-0">
          <DeleteNow page={page} isSuggested={isDeleteNow} />
          <LetS3 page={page} isSuggested={!isDeleteNow} />
        </div>
        <section>
          <h3 class={B_H}>Before you run it</h3>
          <Findings block={{ kind: "findings", items: page.checks, empty: "" }} />
        </section>
      </div>
    </>
  );
}

export function EmptyTab({ bucket }: { bucket: string }) {
  const read = useRead<EmptyPage>(emptyAddress(bucket));
  return (
    <div class={PLAN}>
      {read.reading ? <Waiting service="s3">Reading the bucket's size, settings and trails…</Waiting> : null}
      {read.error ? <p class={`${B_NOTE} aa-b-warn`}>{read.error}</p> : null}
      {read.data ? <Plan page={read.data} /> : null}
    </div>
  );
}
