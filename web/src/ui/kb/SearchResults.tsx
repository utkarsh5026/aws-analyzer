/**
 * What the Search tab of a knowledge base's page found (server/kb_search.py): a question's passages as cards, best
 * first, beside the files they come from; the same question under several settings as a table of ranks; or test
 * questions, each with where the file that should answer it came up. Each opens with its verdict and its numbers.
 */

import { useState } from "preact/hooks";
import type { PageFinding } from "../../api/errors";
import type {
  CheckedCase,
  ComparedPassage,
  ComparedSetting,
  FoundFile,
  FoundPassage,
  KbCheckPage,
  KbComparePage,
  KbSearchPage,
} from "../../api/kbSearch";
import { HitText, ScoreBar } from "../../blocks/Bedrock";
import { safeHref, scoreText } from "../../blocks/bedrockParts";
import { FILES_TAB, kbChatPage, kbPage, kbPageForAction } from "../../lib/kbPages";
import { askOf, askOptions, costWords, metadataLabels, SEARCH_TAB, tookSeconds } from "../../lib/kbSearch";
import { FL_STATUS } from "../listLook";
import { GHOST, OV_ENTER, OV_PANEL, OV_PANEL_HEAD, PILL } from "../look";
import { Counted, Fixes, METER, METER_FILL, STRIP, Stat, VerdictPanel, whole } from "../overview/Parts";
import { kbFixLabel } from "./kbActions";
import { widthOf } from "./OverviewCharts";

const LONG_TEXT = 320;
const PERCENT = 100;
const MARKS = "tw:[&_mark]:bg-accent-soft tw:[&_mark]:text-inherit tw:[&_mark]:rounded-xs";
const PASSAGE =
  "aa-kbs-passage tw:grid tw:grid-cols-[28px_minmax(0,1fr)] tw:gap-x-3 tw:py-3.5 tw:border-t tw:border-t-line tw:first:border-t-0";
const RANK = [
  "tw:grid tw:place-items-center tw:w-[24px] tw:h-[24px] tw:rounded-full tw:bg-paper-2 tw:text-muted",
  "tw:font-mono tw:text-[.74rem] tw:font-semibold tw:[.aa-best_&]:bg-accent tw:[.aa-best_&]:text-surface",
].join(" ");
const TEXT = [
  "aa-kbs-text tw:mt-1 tw:mb-0 tw:text-[.9rem] tw:leading-[1.6] tw:whitespace-pre-line tw:[overflow-wrap:anywhere]",
  "tw:[&.aa-short]:[display:-webkit-box] tw:[&.aa-short]:[-webkit-box-orient:vertical]",
  "tw:[&.aa-short]:[-webkit-line-clamp:3] tw:[&.aa-short]:overflow-hidden",
  MARKS,
].join(" ");
const MATRIX = [
  "aa-kbs-matrix tw:w-full tw:border-collapse tw:text-[.86rem] tw:[&_th]:font-medium tw:[&_th]:text-left",
  "tw:[&_th]:align-bottom tw:[&_th]:pb-2 tw:[&_td]:border-t tw:[&_td]:border-t-line tw:[&_td]:py-1.5",
  "tw:[&_:is(th,td):not(:first-child)]:w-[108px] tw:[&_:is(th,td):not(:first-child)]:text-center",
  "tw:[&_small]:block tw:[&_small]:text-muted tw:[&_small]:font-normal tw:[&_small]:text-[.76rem]",
  MARKS,
].join(" ");
const CASE = [
  "aa-kbs-case tw:grid tw:grid-cols-[minmax(0,1fr)_auto_9em] tw:gap-x-4 tw:items-center tw:py-2.5",
  "tw:border-t tw:border-t-line tw:first:border-t-0 tw:text-[.88rem]",
].join(" ");
const PLACE = [
  "tw:block tw:w-3 tw:h-3 tw:rounded-[3px] tw:bg-paper-2 tw:[&.aa-here]:bg-ok",
  "tw:[.aa-missed_&]:[box-shadow:inset_0_0_0_1px_var(--bad)] tw:[.aa-missed_&]:bg-bad-soft",
].join(" ");

/** Where a source opens: an S3 file on the Files tab, a web page at its own address, null for anything else. */
function sourceHref(kb: string, uri: string): string | null {
  return uri.startsWith("s3://") ? kbPage(kb, FILES_TAB, { file: uri }) : safeHref(uri);
}

function SourceLink({ kb, uri, name }: { kb: string; uri: string; name: string }) {
  const href = sourceHref(kb, uri);
  if (!href) return <span class="tw:font-mono">{name}</span>;
  const isOutside = !href.startsWith("#");
  return (
    <a
      class="tw:font-mono"
      href={href}
      title={uri}
      target={isOutside ? "_blank" : undefined}
      rel={isOutside ? "noopener noreferrer" : undefined}
    >
      {name}
    </a>
  );
}

/** Its page and score, small, after a source's name: ' · page 3 · 0.71'. */
function pageWords(page: number | null): string {
  return page === null ? "" : ` · page ${page}`;
}

function PassageCard({ kb, passage }: { kb: string; passage: FoundPassage }) {
  const [isOpen, setOpen] = useState(false);
  const length = passage.parts.reduce((sum, part) => sum + part.text.length, 0);
  const isLong = length > LONG_TEXT;
  const labels = metadataLabels(passage.metadata);
  return (
    <li class={`${PASSAGE}${passage.rank === 1 ? " aa-best" : ""}`}>
      <span class={RANK}>{passage.rank}</span>
      <div class="tw:min-w-0">
        <div class="tw:flex tw:flex-wrap tw:items-center tw:gap-2 tw:text-[.88rem]">
          <span class="tw:font-semibold">
            <SourceLink kb={kb} uri={passage.uri} name={passage.name} />
          </span>
          <span class="tw:text-muted">{pageWords(passage.page)}</span>
          <span class="tw:ml-auto tw:inline-flex tw:items-center tw:gap-2 tw:text-muted tw:text-[.8rem]">
            <ScoreBar share={passage.share} />
            {passage.score === null ? "" : scoreText(passage.score)}
          </span>
        </div>
        <p class={`${TEXT}${isLong && !isOpen ? " aa-short" : ""}`}>
          <HitText parts={passage.parts} />
        </p>
        <div class="tw:flex tw:flex-wrap tw:items-center tw:gap-1.5 tw:mt-1.5 tw:empty:hidden">
          {isLong ? (
            <button type="button" class={GHOST} aria-expanded={isOpen} onClick={() => setOpen(!isOpen)}>
              {isOpen ? "Show less" : "Show it all"}
            </button>
          ) : null}
          {labels.map((label) => (
            <span key={label} class={PILL}>
              {label}
            </span>
          ))}
        </div>
      </div>
    </li>
  );
}

function FilesFound({ kb, files }: { kb: string; files: FoundFile[] }) {
  const most = Math.max(1, ...files.map((file) => file.passages));
  return (
    <section
      class={`${OV_PANEL} aa-kbs-files ${OV_ENTER}`}
      style={{ "--aa-step": 4 }}
      aria-label="Where they come from"
    >
      <div class={OV_PANEL_HEAD}>
        <h2>Where they come from</h2>
        <span>passages</span>
      </div>
      <ul class="tw:flex tw:flex-col tw:gap-2.5 tw:m-0 tw:p-0 tw:list-none tw:text-[.84rem]">
        {files.map((file) => (
          <li key={file.uri}>
            <div class="tw:flex tw:justify-between tw:gap-2">
              <SourceLink kb={kb} uri={file.uri} name={file.name} />
              <b>{file.passages}</b>
            </div>
            <div class={`${METER} tw:[&]:mt-1`} aria-hidden="true">
              <i class={METER_FILL} style={{ width: widthOf(file.passages, most) }} />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Tips({ kb, findings }: { kb: string; findings: PageFinding[] }) {
  if (!findings.length) return null;
  return (
    <Fixes
      findings={findings}
      passing={[]}
      empty=""
      pageFor={(action) => kbPageForAction(kb, action)}
      labelFor={kbFixLabel}
      offered={new Set()}
    />
  );
}

function Spent({ seconds, cost }: { seconds?: number; cost: number }) {
  return (
    <Stat label="Took and cost">
      <dd>
        {seconds === undefined ? costWords(cost) : tookSeconds(seconds)}
        <small>{seconds === undefined ? "estimate" : `${costWords(cost)}, estimate`}</small>
      </dd>
    </Stat>
  );
}

/** A question's passages, best first, beside the files they come from. */
export function SearchFound({ page, kb }: { page: KbSearchPage; kb: string }) {
  const best = page.passages[0];
  const inChat = { label: "Ask it in the chat", href: kbChatPage(kb, page.question), isPrimary: true };
  return (
    <>
      <VerdictPanel verdict={page.verdict} findings={page.findings} links={best ? [inChat] : []} />
      <dl class={`${STRIP} ${OV_ENTER}`} style={{ "--aa-step": 1 }}>
        <Stat label="Passages found" tone={page.passages.length ? "" : "bad"}>
          <dd>
            <Counted value={page.passages.length} format={whole} />
            <small>{`of ${page.asked} asked for`}</small>
          </dd>
        </Stat>
        <Stat label="From files">
          <dd>
            <Counted value={page.files.length} format={whole} />
          </dd>
        </Stat>
        <Stat label="Best score">
          <dd>{best && best.score !== null ? scoreText(best.score) : "—"}</dd>
        </Stat>
        <Stat label="Searched">
          <dd class="tw:text-[.95rem]! tw:leading-snug tw:pt-1">
            {page.searched}
            {page.reranked ? <small>reranked</small> : null}
          </dd>
        </Stat>
        <Spent seconds={page.seconds} cost={page.cost} />
      </dl>
      <div class="tw:grid tw:grid-cols-[minmax(0,1fr)_300px] tw:gap-5 tw:items-start">
        <div class="tw:flex tw:flex-col tw:gap-4.5 tw:min-w-0">
          {page.passages.length ? (
            <section class={`${OV_PANEL} ${OV_ENTER}`} style={{ "--aa-step": 2 }} aria-label="Passages">
              <div class={OV_PANEL_HEAD}>
                <h2>What a model would be given</h2>
                <span>best first, your words marked; scores compare only with each other</span>
              </div>
              <ol class="tw:m-0 tw:p-0 tw:list-none">
                {page.passages.map((passage) => (
                  <PassageCard key={passage.rank} kb={kb} passage={passage} />
                ))}
              </ol>
            </section>
          ) : null}
          <Tips kb={kb} findings={page.findings} />
        </div>
        {page.files.length ? <FilesFound kb={kb} files={page.files} /> : null}
      </div>
    </>
  );
}

/** A rank's cell, stronger the nearer the top; a dash for a passage that setting didn't find. */
function RankCell({ rank, asked }: { rank: number | null; asked: number }) {
  if (rank === null) return <td class="tw:text-muted">–</td>;
  const strength = Math.round(((asked - rank + 1) / asked) * 45) + 8;
  return (
    <td>
      <span
        class="tw:inline-block tw:min-w-9 tw:py-0.5 tw:rounded-md tw:font-mono tw:text-[.8rem]"
        style={{ background: `color-mix(in srgb, var(--accent) ${strength}%, var(--surface))` }}
      >
        {rank}
      </span>
    </td>
  );
}

function MatrixRow({ kb, passage, settings }: { kb: string; passage: ComparedPassage; settings: ComparedSetting[] }) {
  return (
    <tr>
      <td class="tw:pr-4">
        <SourceLink kb={kb} uri={passage.uri} name={passage.name} />
        <span class="tw:text-muted">{pageWords(passage.page)}</span>
        <span class="tw:block tw:max-w-[70ch] tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap tw:text-muted tw:text-[.8rem]">
          <HitText parts={passage.parts} />
        </span>
      </td>
      {settings.map((setting, index) => (
        <RankCell key={`${setting.search}${setting.n}`} rank={passage.ranks[index] ?? null} asked={setting.n} />
      ))}
    </tr>
  );
}

/** The same question under several settings: a row per passage, its rank under each. */
export function SearchCompared({ page, kb }: { page: KbComparePage; kb: string }) {
  const ran = page.settings.filter((setting) => !setting.error);
  const failed = page.settings.filter((setting) => setting.error);
  const tryIt = (setting: ComparedSetting) => {
    const ask = askOf({ question: page.question, n: String(setting.n), type: setting.search_type });
    return kbPage(kb, SEARCH_TAB, askOptions(ask));
  };
  return (
    <>
      <VerdictPanel verdict={page.verdict} links={[]} />
      {ran.length ? (
        <section class={`${OV_PANEL} ${OV_ENTER}`} style={{ "--aa-step": 1 }} aria-label="Ranks under each setting">
          <div class={OV_PANEL_HEAD}>
            <h2>Where each passage ranks</h2>
            <span>{`a dash: not found · ${costWords(page.cost)} for all of them, estimate`}</span>
          </div>
          <table class={MATRIX}>
            <thead>
              <tr>
                <th>Passage</th>
                {ran.map((setting) => (
                  <th key={`${setting.search}${setting.n}`}>
                    <a href={tryIt(setting)} title="Search with this setting">
                      {setting.search}
                    </a>
                    <small>{`${setting.n} passages`}</small>
                    <small>{`${setting.files} files · ${tookSeconds(setting.seconds)}`}</small>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {page.passages.map((passage, index) => (
                <MatrixRow key={index} kb={kb} passage={passage} settings={ran} />
              ))}
            </tbody>
          </table>
        </section>
      ) : null}
      {failed.map((setting) => (
        <p key={`${setting.search}${setting.n}`} class="tw:m-0 tw:text-muted tw:text-[.86rem]">
          {`${setting.search}, ${setting.n} passages, couldn't run: ${setting.error}`}
        </p>
      ))}
    </>
  );
}

function CaseRow({ kb, tested, asked }: { kb: string; tested: CheckedCase; asked: number }) {
  const isFound = tested.rank !== null;
  const places = Array.from({ length: asked }, (_, index) => index + 1);
  const instead = tested.first.slice(0, 2).join(", ");
  return (
    <li class={`${CASE}${isFound ? "" : " aa-missed"}`}>
      <span class="tw:min-w-0">
        <a href={kbPage(kb, SEARCH_TAB, { question: tested.question, n: String(asked) })}>{tested.question}</a>
        <span class="tw:block tw:text-muted tw:text-[.8rem]">
          {"should find "}
          <span class="tw:font-mono">{tested.expected}</span>
          {isFound || !instead ? "" : `, found ${instead} first`}
        </span>
      </span>
      <span class="tw:flex tw:gap-[3px]" aria-hidden="true">
        {places.map((place) => (
          <i key={place} class={`${PLACE}${place === tested.rank ? " aa-here" : ""}`} />
        ))}
      </span>
      <span class={`${FL_STATUS} aa-tone-${isFound ? "ok" : "bad"} tw:justify-self-start`}>
        {isFound ? `#${tested.rank}` : `not in the top ${asked}`}
      </span>
    </li>
  );
}

/** Test questions, the missed ones first, each with where its file came up. */
export function QuestionsChecked({ page, kb }: { page: KbCheckPage; kb: string }) {
  const found = page.cases.filter((tested) => tested.rank !== null).length;
  return (
    <>
      <VerdictPanel verdict={page.verdict} findings={page.findings} links={[]} />
      <dl class={`${STRIP} ${OV_ENTER}`} style={{ "--aa-step": 1 }}>
        <Stat label="Found their file" tone={found < page.cases.length ? "warn" : ""}>
          <dd>
            <Counted value={found} format={whole} />
            <small>{`of ${page.cases.length}, ${Math.round(page.hit_rate * PERCENT)}%`}</small>
          </dd>
          <div class={METER} aria-hidden="true">
            <i class={METER_FILL} style={{ width: widthOf(found, page.cases.length) }} />
          </div>
        </Stat>
        <Stat label="How high, on average">
          <dd title="Mean reciprocal rank: 1.0 when the right file always comes first, 0.5 when it's second">
            <Counted value={page.mrr} format={(value) => value.toFixed(2)} />
            <small>MRR, 1.00 is always first</small>
          </dd>
        </Stat>
        <Stat label="Searched">
          <dd class="tw:text-[.95rem]! tw:leading-snug tw:pt-1">
            {page.searched}
            <small>{`${page.asked} passages`}</small>
          </dd>
        </Stat>
        <Spent seconds={page.seconds} cost={page.cost} />
      </dl>
      <section class={`${OV_PANEL} ${OV_ENTER}`} style={{ "--aa-step": 2 }} aria-label="Test questions">
        <div class={OV_PANEL_HEAD}>
          <h2>Each question</h2>
          <span>a square per place, green where its file came up</span>
        </div>
        <ol class="tw:m-0 tw:p-0 tw:list-none">
          {page.cases.map((tested) => (
            <CaseRow key={`${tested.question}|${tested.expected}`} kb={kb} tested={tested} asked={page.asked} />
          ))}
        </ol>
      </section>
      <Tips kb={kb} findings={page.findings} />
    </>
  );
}
