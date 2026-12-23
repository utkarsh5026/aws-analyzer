/**
 * The What's new page (#/whats-new?since=0.83.0): each release with what it added, changed and fixed, the ones that
 * came with the last upgrade marked New and ruled off from the ones before. The version before the upgrade is in the
 * address, so a reload keeps the marks.
 */

import { ChevronDown } from "lucide-preact";
import { useEffect, useState } from "preact/hooks";
import type { Change, ChangeGroup, Release, WhatsNew } from "../../api/whatsNew";
import { countChanges, RELEASES_AT_ONCE, releaseDate, releasesBrought, whatsNewAddress } from "../../lib/whatsNew";
import { currentRoute, sawUpdate } from "../../state";
import { Icon } from "../Icon";
import { GHOST, LABEL, LOADING } from "../look";
import { Nothing, Trouble } from "../nim/Said";
import { useRead } from "../useRead";
import { ChangeMark, Line } from "./parts";

const PAGE = [
  "aa-news-page tw:max-w-[820px] tw:mx-auto tw:[&_code]:py-[1px] tw:[&_code]:px-[5px]",
  "tw:[&:is(html_*)_code]:rounded-[5px] tw:[&_code]:bg-paper-2 tw:[&_code]:[font:.88em_var(--mono)]",
  "tw:[&_code]:[overflow-wrap:anywhere] tw:[&_a]:text-accent",
].join(" ");
const RELEASE = [
  "aa-news-release tw:mt-5 tw:py-5 tw:px-6 tw:border tw:border-line tw:rounded-2xl tw:bg-surface",
  "tw:[&.aa-new]:border-accent",
].join(" ");
const RELEASE_HEAD =
  "aa-news-head tw:flex tw:flex-wrap tw:items-center tw:gap-3 tw:[&_h2]:m-0 tw:[&_h2]:text-[1.25rem]";
const NEW_BADGE = [
  "aa-news-badge tw:py-[1px] tw:px-2.5 tw:rounded-full tw:bg-accent-soft tw:text-accent-deep tw:text-[.75rem]",
  "tw:font-semibold",
].join(" ");
const CHANGE = [
  "aa-news-change tw:grid tw:grid-cols-[22px_minmax(0,1fr)] tw:gap-3 tw:mt-3.5 tw:leading-[1.55]",
  "tw:[&_img]:rounded-[4px]",
].join(" ");
const POINTS = "aa-news-points tw:mt-1 tw:mx-0 tw:mb-0 tw:pl-4.5 tw:text-muted tw:text-[.9rem] tw:[&_li]:mt-0.5";

function ChangeItem({ change }: { change: Change }) {
  return (
    <li class={CHANGE}>
      <ChangeMark about={change.service} />
      <div>
        <Line parts={change.headline} />
        {change.pulls.map((pull) => (
          <a
            key={pull.href}
            class="tw:ml-2 tw:text-[.8rem] tw:no-underline tw:hover:underline"
            href={pull.href}
            target="_blank"
            rel="noreferrer"
            title="The change on GitHub"
          >
            {pull.label}
          </a>
        ))}
        {change.points.length ? (
          <ul class={POINTS}>
            {change.points.map((point, place) => (
              <li key={`${place}-${point[0]?.text}`}>
                <Line parts={point} />
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </li>
  );
}

function Changes({ group }: { group: ChangeGroup }) {
  return (
    <section class="tw:mt-5" aria-label={group.title}>
      <h3 class={LABEL}>{group.title}</h3>
      <ul class="tw:m-0 tw:p-0 tw:list-none">
        {group.changes.map((change, place) => (
          <ChangeItem key={`${place}-${change.headline[0]?.text}`} change={change} />
        ))}
      </ul>
    </section>
  );
}

function ReleaseCard({ release, running }: { release: Release; running: string }) {
  const name = release.version || "Not released yet";
  return (
    <article class={`${RELEASE}${release.is_new ? " aa-new" : ""}`} aria-label={name}>
      <header class={RELEASE_HEAD}>
        <h2>{name}</h2>
        {release.is_new ? <span class={NEW_BADGE}>New</span> : null}
        <span class="tw:text-muted tw:text-[.88rem]">
          {release.date ? releaseDate(release.date) : "in this checkout only"}
          {release.version === running ? " · the version you're running" : ""}
        </span>
      </header>
      {release.groups.map((group) => (
        <Changes key={group.title} group={group} />
      ))}
    </article>
  );
}

function summary(news: WhatsNew): string {
  if (!news.since) return `You're running aws-analyzer ${news.version}.`;
  const brought = releasesBrought(news);
  const changes = countChanges(brought);
  const versions = brought.length === 1 ? "1 release" : `${brought.length} releases`;
  return `You went from ${news.since} to ${news.version}: ${changes} ${changes === 1 ? "change" : "changes"} in ${versions}.`;
}

export function WhatsNewPage() {
  const since = currentRoute().args.since ?? "";
  const [count, setCount] = useState(RELEASES_AT_ONCE);
  const { data, error, reading } = useRead<WhatsNew>(whatsNewAddress(since, count));
  const [shown, setShown] = useState<WhatsNew | null>(null);

  useEffect(sawUpdate, []);
  useEffect(() => {
    if (data) setShown(data);
  }, [data]);

  if (error) return <Trouble>{`Couldn't read what's new: ${error}`}</Trouble>;
  if (!shown) return <p class={LOADING}>Reading what's new…</p>;
  return (
    <div class={PAGE}>
      <h1 class="tw:m-0 tw:text-[1.9rem] tw:[letter-spacing:-.02em]">What's new</h1>
      <p class="tw:mt-1.5 tw:mb-0 tw:text-muted">{summary(shown)}</p>
      {shown.releases.length ? null : (
        <Nothing>
          <p>This copy of aws-analyzer came without its release notes.</p>
        </Nothing>
      )}
      {shown.releases.map((release) => (
        <ReleaseCard key={release.version} release={release} running={shown.version} />
      ))}
      {shown.earlier ? (
        <p class="tw:mt-5 tw:text-center">
          <button
            type="button"
            class={GHOST}
            disabled={reading}
            onClick={() => setCount(shown.releases.length + RELEASES_AT_ONCE)}
          >
            <Icon of={ChevronDown} />
            {`Show earlier releases (${shown.earlier})`}
          </button>
        </p>
      ) : null}
    </div>
  );
}
