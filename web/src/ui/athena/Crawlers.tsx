/**
 * The Crawlers tab: Glue's crawlers, the ones that failed or stopped first, beside the picked one: when it runs, what
 * its last crawl did to the catalog, where it looks, why it failed and the command to run. The crawler picked is in the
 * address (crawler=).
 */

import type { AthenaPage, ListedCrawler } from "../../api/athena";
import { changedAgo } from "../../lib/ago";
import { athenaPage, CRAWLERS_TAB, TABLES_TAB } from "../../lib/athenaPage";
import { browseRoute } from "../../lib/folder";
import { secondsWords } from "../../lib/machinePage";
import { PANEL, PANEL_HEAD } from "../apigateway/TabParts";
import { OV_ENTER } from "../look";
import { Nothing } from "../nim/Said";
import { CAUSE } from "../overview/causeLook";
import { VerdictPanel } from "../overview/Parts";
import { FACTS, FindingBox, Pill } from "./parts";

const LAYOUT = "tw:grid tw:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] tw:gap-4.5 tw:items-start";

function countWords(crawler: ListedCrawler): string {
  const { created, updated, deleted } = crawler;
  if (created === null && updated === null && deleted === null) return "no numbers from Glue";
  return `${created ?? 0} added, ${updated ?? 0} changed, ${deleted ?? 0} removed`;
}

function lastWords(crawler: ListedCrawler): string {
  if (!crawler.last) return "never";
  const took = crawler.seconds ? `, took ${secondsWords(crawler.seconds)}` : "";
  return `${changedAgo(crawler.last)}${took}`;
}

function CrawlerLine({ crawler, isOn, onPick }: { crawler: ListedCrawler; isOn: boolean; onPick: () => void }) {
  return (
    <button
      type="button"
      class={`aa-at-crawler tw:grid-cols-[minmax(0,1fr)_auto] ${CAUSE}${isOn ? " aa-on" : ""}`}
      aria-pressed={isOn}
      onClick={onPick}
    >
      <span class="tw:min-w-0">
        <b class="tw:font-mono tw:text-[.84rem] tw:font-semibold">{crawler.name}</b>
        <span class="tw:block tw:text-muted tw:text-[.78rem] tw:mt-0.5">
          {`${crawler.runs} · last ran ${crawler.last ? changedAgo(crawler.last) : "never"}`}
        </span>
      </span>
      <Pill label={crawler.status} tone={crawler.tone} />
    </button>
  );
}

function CrawlerDetail({ crawler, window }: { crawler: ListedCrawler; window: Record<string, string> }) {
  return (
    <section class={`${PANEL} aa-at-crawler-detail`} aria-label={crawler.name}>
      <div class={PANEL_HEAD}>
        <h2 class="tw:font-mono">{crawler.name}</h2>
        <Pill label={crawler.status} tone={crawler.tone} />
      </div>
      {crawler.error && !crawler.findings.length ? (
        <pre class="aa-at-error tw:mt-0 tw:mb-3 tw:py-2.5 tw:px-3 tw:rounded-lg tw:bg-bad-soft tw:font-mono tw:text-[.78rem] tw:whitespace-pre-wrap tw:[overflow-wrap:anywhere]">
          {crawler.error}
        </pre>
      ) : null}
      <div class="tw:flex tw:flex-col tw:gap-2 tw:mb-4">
        {crawler.findings.map((finding) => (
          <FindingBox key={finding.message} finding={finding} />
        ))}
      </div>
      <dl class={FACTS}>
        <dt>Runs</dt>
        <dd>
          {crawler.runs}
          {crawler.schedule && crawler.schedule !== crawler.runs ? (
            <code class="tw:ml-2 tw:text-muted">{crawler.schedule}</code>
          ) : null}
        </dd>
        <dt>Last crawl</dt>
        <dd>{lastWords(crawler)}</dd>
        <dt>Its tables</dt>
        <dd>{countWords(crawler)}</dd>
        <dt>Writes to</dt>
        <dd>
          {crawler.database ? (
            <a href={athenaPage(TABLES_TAB, { ...window, database: crawler.database })}>{crawler.database}</a>
          ) : (
            "—"
          )}
        </dd>
        <dt>Looks in</dt>
        <dd class="tw:font-mono tw:text-[.78rem]">
          {crawler.targets.map((target) => (
            <span key={target} class="tw:block">
              {target.startsWith("s3://") ? <a href={browseRoute({ uri: target })}>{target}</a> : target}
            </span>
          ))}
        </dd>
      </dl>
    </section>
  );
}

/** The Crawlers tab; `args` are the address's, which pick the crawler. */
export function Crawlers(props: { page: AthenaPage; window: Record<string, string>; args: Record<string, string> }) {
  const { page, window, args } = props;
  const picked = page.crawlers.find((crawler) => crawler.name === args.crawler) ?? page.crawlers[0];
  const verdict = page.verdicts.crawlers;
  if (!picked) return <Nothing>{verdict?.headline ?? "There are no crawlers here."}</Nothing>;
  return (
    <>
      {verdict ? <VerdictPanel verdict={verdict} links={[]} /> : null}
      <div class={`${LAYOUT} ${OV_ENTER}`} style={{ "--aa-step": 1 }}>
        <section class={PANEL} aria-label="Every crawler">
          <div class={PANEL_HEAD}>
            <h2>Every crawler</h2>
            <span>the ones that need a look first</span>
          </div>
          {page.crawlers.map((crawler) => (
            <CrawlerLine
              key={crawler.name}
              crawler={crawler}
              isOn={crawler.name === picked.name}
              onPick={() => location.replace(athenaPage(CRAWLERS_TAB, { ...window, crawler: crawler.name }))}
            />
          ))}
        </section>
        <CrawlerDetail key={picked.name} crawler={picked} window={window} />
      </div>
    </>
  );
}
