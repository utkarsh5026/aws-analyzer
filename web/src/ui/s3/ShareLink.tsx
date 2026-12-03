/**
 * The file panel's Share link tab, from GET /api/s3/share: a presigned link and how long it really works. A link
 * can't outlive the credentials that signed it, so with a role's or SSO's temporary credentials a 7-day link may get
 * 47 minutes; the tab says so, gives the real end time, each length's real lifetime, and the CLI line for a profile
 * with longer-lived keys. Each pick signs a new link (no request to S3: signing happens here).
 */

import { useEffect, useState } from "preact/hooks";
import { api } from "../../api/client";
import { type SharePage, shareAddress } from "../../api/s3plans";
import type { BrowsedEntry } from "../../api/types";
import { CopyButton } from "../../blocks/actions";
import { clockWords, lifetimeWords } from "../../lib/s3Plans";
import { B_NOTE, B_PRE, B_WRAP, CHIP, LOADING, PLAN, PLAN_NOTE } from "../look";

const PLAN_CHIPS = [
  "aa-plan-chips tw:flex tw:flex-wrap tw:gap-2 tw:m-0 tw:p-0 tw:border-0 tw:[&_legend]:w-full",
  "tw:[&_legend]:mb-1.5 tw:[&_legend]:p-0 tw:[&_legend]:text-muted tw:[&_legend]:text-[.8rem]",
].join(" ");
const PLAN_CUT = [
  "aa-plan-cut tw:[.aa-plan-chips_&:not(.aa-on)]:[border-style:dashed]",
  "tw:[.aa-plan-chips_&:not(.aa-on)]:text-muted",
].join(" ");
const SHARE_LINK = [
  "aa-share-link tw:flex tw:gap-2 tw:items-center tw:[&_input]:flex-1 tw:[&_input]:min-w-0",
  "tw:[&_input]:py-[7px] tw:[&_input]:px-2.5 tw:[&_input]:border tw:[&_input]:border-line-2",
  "tw:[&:is(html_*)_input]:rounded-lg tw:[&_input]:bg-paper tw:[&_input]:text-ink",
  "tw:[&_input]:[font:.8rem_var(--mono)]",
].join(" ");
const PLAN_CARDS = [
  "aa-plan-cards tw:grid tw:grid-cols-[repeat(auto-fit,minmax(170px,1fr))] tw:gap-2.5 tw:m-0",
  "tw:[&_div]:py-2.5 tw:[&_div]:px-3.5 tw:[&_div]:border tw:[&_div]:border-line",
  "tw:[&:is(html_*)_div]:rounded-[10px] tw:[&_div]:bg-surface tw:[&_dt]:text-muted",
  "tw:[&_dt]:text-[.78rem] tw:[&_dd]:mt-0.5 tw:[&_dd]:mx-0 tw:[&_dd]:mb-0 tw:[&_dd]:text-[1.15rem]",
  "tw:[&_dd]:font-semibold",
].join(" ");

const FIRST_ASK_SECONDS = 3600;

function Picks({ page, asked, pick }: { page: SharePage; asked: number; pick: (seconds: number) => void }) {
  return (
    <fieldset class={PLAN_CHIPS}>
      <legend>How long the link works</legend>
      {page.picks.map((each) => {
        const isCut = each.seconds < each.asked_seconds;
        const gets = each.seconds === 0 ? "won't work" : `gets ${lifetimeWords(each.seconds)}`;
        return (
          <button
            key={each.label}
            type="button"
            aria-pressed={each.asked_seconds === asked}
            class={`${CHIP}${each.asked_seconds === asked ? " aa-on" : ""}${isCut ? ` ${PLAN_CUT}` : ""}`}
            onClick={() => pick(each.asked_seconds)}
          >
            {each.label}
            {isCut ? ` · ${gets}` : ""}
          </button>
        );
      })}
    </fieldset>
  );
}

function Lifetime({ page }: { page: SharePage }) {
  if (page.seconds === 0) return <p class={`${B_NOTE} aa-b-warn`}>{page.why_shorter}</p>;
  if (page.is_cut_short) {
    return (
      <p class={`${B_NOTE} aa-b-warn`}>
        <strong>
          This link works for {lifetimeWords(page.seconds)}, not {lifetimeWords(page.asked_seconds)}.
        </strong>{" "}
        {page.why_shorter}
      </p>
    );
  }
  const unknownEnd = page.is_temporary && !page.credentials_end;
  return (
    <p class={B_NOTE}>
      This link works for {lifetimeWords(page.seconds)}, until {clockWords(page.ends_at)}.
      {unknownEnd
        ? " It's signed with temporary credentials whose end isn't known here: if they end sooner, so does the link."
        : ""}
    </p>
  );
}

export function ShareLink({ entry }: { entry: BrowsedEntry }) {
  const [asked, setAsked] = useState(FIRST_ASK_SECONDS);
  const [page, setPage] = useState<SharePage | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let isCurrent = true;
    setError("");
    api<SharePage>(shareAddress(entry.uri, asked))
      .then((answer) => isCurrent && setPage(answer))
      .catch((problem) => isCurrent && setError(problem instanceof Error ? problem.message : String(problem)));
    return () => {
      isCurrent = false;
    };
  }, [entry.uri, asked]);

  if (error) return <p class={`${B_NOTE} aa-b-warn`}>{error}</p>;
  if (!page) return <p class={LOADING}>Signing a link…</p>;
  return (
    <div class={`${PLAN} aa-share tw:py-1 tw:px-0.5`}>
      {entry.archived ? (
        <p class={`${B_NOTE} aa-b-warn`}>The file is archived: the link works only once it's restored.</p>
      ) : null}
      <Lifetime page={page} />
      <Picks page={page} asked={asked} pick={setAsked} />
      {page.seconds > 0 ? (
        <div class={SHARE_LINK}>
          <input
            type="text"
            readOnly
            value={page.url}
            aria-label="The link"
            onFocus={(e) => e.currentTarget.select()}
          />
          <CopyButton text={page.url} label="Copy link" />
        </div>
      ) : null}
      <dl class={PLAN_CARDS}>
        <div>
          <dt>Works until</dt>
          <dd>{page.seconds > 0 ? clockWords(page.ends_at) : "—"}</dd>
        </div>
        <div>
          <dt>Who can open it</dt>
          <dd>Anyone who has it</dd>
        </div>
        <div>
          <dt>Signed with</dt>
          <dd>{page.is_temporary ? "Temporary credentials" : "A long-term key"}</dd>
        </div>
      </dl>
      <p class={PLAN_NOTE}>
        A link can't be taken back once it's sent: it stops only when it expires, or when the credentials that signed it
        are revoked. For a longer one, sign it with a profile that has an IAM user's key:
      </p>
      <div class={B_PRE}>
        <CopyButton text={`${page.command} --profile <profile>`} />
        <pre class={B_WRAP}>{`${page.command} --profile <profile>`}</pre>
      </div>
    </div>
  );
}
