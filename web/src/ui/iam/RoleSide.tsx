/**
 * The Overview's side column: how the role is set up (when it was made and last used, how long a session lasts, its
 * boundary and tags), and the question it answers best, asked from here.
 */

import { ArrowRight, KeyRound } from "lucide-preact";
import type { ComponentChildren } from "preact";
import type { RolePage } from "../../api/iam";
import { changedAgo } from "../../lib/ago";
import { dateWords } from "../../lib/ecs";
import { CHECK_TAB, checkPage, rolePage, sessionWords, suggestedChecks } from "../../lib/iam";
import { Icon } from "../Icon";
import { OV_ENTER, OV_PANEL, OV_PANEL_HEAD } from "../look";
import { BUTTON } from "../overview/Parts";

const ROWS = [
  "tw:grid tw:grid-cols-[auto_minmax(0,1fr)] tw:gap-x-4 tw:gap-y-1.5 tw:m-0 tw:text-[.84rem] tw:[&_dt]:text-muted",
  "tw:[&_dd]:m-0 tw:[&_dd]:text-right tw:[&_dd]:[overflow-wrap:anywhere]",
].join(" ");
const MOST_QUESTIONS = 3;
const OWNERS: Record<string, string> = {
  yours: "this account",
  "sign-on": "IAM Identity Center",
  aws: "an AWS service",
};

function Row({ label, children }: { label: string; children: ComponentChildren }) {
  return (
    <>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </>
  );
}

function SetUp({ page }: { page: RolePage }) {
  const { role } = page;
  const tags = Object.entries(role.tags);
  return (
    <section class={`${OV_PANEL} aa-iam-setup ${OV_ENTER}`} style={{ "--aa-step": 6 }} aria-label="How it's set up">
      <div class={OV_PANEL_HEAD}>
        <h2>How it's set up</h2>
      </div>
      {role.description ? <p class="tw:mt-0 tw:mb-2 tw:text-[.86rem]">{role.description}</p> : null}
      <dl class={ROWS}>
        <Row label="Looked after by">{OWNERS[role.owner] ?? role.owner}</Row>
        <Row label="Made">{role.created ? dateWords(role.created) : "unknown"}</Row>
        <Row label="Last used">
          {role.last_used
            ? [changedAgo(role.last_used), role.last_used_region].filter(Boolean).join(" in ")
            : "never, that IAM knows of"}
        </Row>
        {role.max_session ? <Row label="A session lasts">{`up to ${sessionWords(role.max_session)}`}</Row> : null}
        <Row label="Boundary">{role.boundary ? <code>{role.boundary.split("/").at(-1)}</code> : "none"}</Row>
        {tags.length ? <Row label="Tags">{tags.map(([key, value]) => `${key}=${value}`).join(", ")}</Row> : null}
      </dl>
    </section>
  );
}

function Questions({ page }: { page: RolePage }) {
  const { name } = page.role;
  return (
    <section class={`${OV_PANEL} aa-iam-ask ${OV_ENTER}`} style={{ "--aa-step": 7 }} aria-label="Can it do this?">
      <div class={OV_PANEL_HEAD}>
        <h2>Got an AccessDenied?</h2>
      </div>
      <p class="tw:mt-0 tw:mb-3 tw:text-muted tw:text-[.84rem]">
        Paste the error, or name an action: IAM says whether this role may do it, and what stops it.
      </p>
      <a class={`${BUTTON} aa-primary`} href={rolePage(name, CHECK_TAB)}>
        <Icon of={KeyRound} size={14} />
        Can it do this?
        <Icon of={ArrowRight} size={14} />
      </a>
      <ul class="tw:mt-3 tw:mb-0 tw:p-0 tw:list-none tw:text-[.8rem]">
        {suggestedChecks(page)
          .slice(0, MOST_QUESTIONS)
          .map(({ action, resource }) => (
            <li key={action} class="tw:py-0.5 tw:truncate">
              <a href={checkPage(name, action, resource)}>
                <code>{action}</code>
              </a>
            </li>
          ))}
      </ul>
    </section>
  );
}

export function RoleSide({ page }: { page: RolePage }) {
  return (
    <aside class="aa-iam-side tw:sticky tw:top-4 tw:flex tw:flex-col tw:gap-4.5 tw:min-w-0">
      <SetUp page={page} />
      <Questions page={page} />
    </aside>
  );
}
