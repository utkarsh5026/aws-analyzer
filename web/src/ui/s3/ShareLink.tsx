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

const FIRST_ASK_SECONDS = 3600;

function Picks({ page, asked, pick }: { page: SharePage; asked: number; pick: (seconds: number) => void }) {
  return (
    <fieldset class="aa-plan-chips">
      <legend>How long the link works</legend>
      {page.picks.map((each) => {
        const isCut = each.seconds < each.asked_seconds;
        const gets = each.seconds === 0 ? "won't work" : `gets ${lifetimeWords(each.seconds)}`;
        return (
          <button
            key={each.label}
            type="button"
            aria-pressed={each.asked_seconds === asked}
            class={`aa-chip${each.asked_seconds === asked ? " aa-on" : ""}${isCut ? " aa-plan-cut" : ""}`}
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
  if (page.seconds === 0) return <p class="aa-b-note aa-b-warn">{page.why_shorter}</p>;
  if (page.is_cut_short) {
    return (
      <p class="aa-b-note aa-b-warn">
        <strong>
          This link works for {lifetimeWords(page.seconds)}, not {lifetimeWords(page.asked_seconds)}.
        </strong>{" "}
        {page.why_shorter}
      </p>
    );
  }
  const unknownEnd = page.is_temporary && !page.credentials_end;
  return (
    <p class="aa-b-note">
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

  if (error) return <p class="aa-b-note aa-b-warn">{error}</p>;
  if (!page) return <p class="aa-loading">Signing a link…</p>;
  return (
    <div class="aa-plan aa-share">
      {entry.archived ? (
        <p class="aa-b-note aa-b-warn">The file is archived: the link works only once it's restored.</p>
      ) : null}
      <Lifetime page={page} />
      <Picks page={page} asked={asked} pick={setAsked} />
      {page.seconds > 0 ? (
        <div class="aa-share-link">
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
      <dl class="aa-plan-cards">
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
      <p class="aa-plan-note">
        A link can't be taken back once it's sent: it stops only when it expires, or when the credentials that signed it
        are revoked. For a longer one, sign it with a profile that has an IAM user's key:
      </p>
      <div class="aa-b-pre">
        <CopyButton text={`${page.command} --profile <profile>`} />
        <pre class="aa-b-wrap">{`${page.command} --profile <profile>`}</pre>
      </div>
    </div>
  );
}
