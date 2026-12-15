/**
 * The file panel's Details tab, answer first: four tiles (size, storage class, what it costs a month to keep,
 * encryption), then what's worth doing about the file (each command folded under its line, a warning's open), then the code to use it
 * (Python, a download, a link to share) and its page in the AWS console, and, when something is coming, its
 * moments on a line from its last change to what comes (a restored copy's end, a lock's end, a lifecycle deletion), and the facts behind all of it: where it
 * is (from the listing, shown at once), what it is, how S3 keeps it, how it's protected, its metadata and tags. S3's
 * part is GET /api/s3/details, read when the tab first opens and kept; Read again in the panel reads it afresh (`again`).
 */

import type { LucideIcon } from "lucide-preact";
import {
  Braces,
  CircleDollarSign,
  Code,
  Database,
  ExternalLink,
  FileText,
  Fingerprint,
  HardDrive,
  History,
  Info,
  Layers,
  Lightbulb,
  Lock,
  ShieldAlert,
  ShieldCheck,
  Tags,
  TriangleAlert,
} from "lucide-preact";
import type { ComponentChildren } from "preact";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import type {
  Advice,
  BrowsedEntry,
  CodeSample,
  DetailFact,
  DetailGroup,
  Moment,
  ObjectDetails,
  Pair,
  Tile,
} from "../../api/types";
import { CopyButton } from "../../blocks/actions";
import { changedAgo } from "../../lib/ago";
import { type Piece, plainLines } from "../../lib/codeTree";
import { dateTimeWords, fileFacts, untilWords } from "../../lib/fileDetails";
import { S3_READING, SPIN, STATUS } from "../look";
import { useMinuteClock } from "../useClock";
import { useRead } from "../useRead";

const CODE_LINES = [
  "aa-code-lines tw:[.aa-s3-code_&]:max-h-[260px] tw:[.aa-s3-code_&]:pt-2 tw:[.aa-s3-code_&]:pr-16",
  "tw:[.aa-s3-code_&]:pb-2 tw:[.aa-s3-code_&]:pl-3 tw:[.aa-s3-code_&]:rounded-lg",
  "tw:[.aa-s3-code_&]:bg-paper tw:[.aa-s3-code_&]:text-[.76rem] tw:[.aa-s3-code_&]:whitespace-pre-wrap",
  "tw:[.aa-s3-code_&]:[overflow-wrap:anywhere]",
  "tw:[.aa-s3-code_&]:[font-feature-settings:'calt'_0,'liga'_0] tw:[&:is(pre)]:m-0",
  "tw:[&:is(pre)]:list-none tw:[&:is(pre)]:border tw:[&:is(pre)]:border-line tw:[&:is(pre)]:rounded-lg",
  "tw:[&:is(pre)]:bg-surface tw:[&:is(pre)]:[font:.8rem/1.6_var(--mono)] tw:[&:is(pre)]:relative",
  "tw:[&:is(pre)]:max-h-[calc(100vh_-_220px)] tw:[&:is(pre)]:overflow-auto tw:[&:is(pre)]:py-1.5",
  "tw:[&:is(pre)]:px-0",
].join(" ");
const S3_TILE = [
  "aa-s3-tile tw:flex tw:flex-col tw:gap-0.5 tw:min-w-0 tw:py-2.5 tw:px-3 tw:border tw:border-line",
  "tw:rounded-[10px] tw:bg-surface",
  "tw:[:where(&).aa-s3-tile-warn]:[border-color:color-mix(in_srgb,var(--warn)_45%,var(--line))]",
].join(" ");
const S3_TILE_LABEL = [
  "aa-s3-tile-label tw:flex tw:items-center tw:gap-1.5 tw:text-muted tw:text-[.74rem]",
  "tw:[&_svg]:flex-none tw:[&_svg]:text-accent tw:[.aa-s3-tile-warn_&_svg]:text-warn",
  "tw:[.aa-s3-tile-ok_&_svg]:text-ok",
].join(" ");
const S3_TILE_VALUE = [
  "aa-s3-tile-value tw:overflow-hidden tw:text-ink tw:text-[1rem] tw:font-semibold tw:leading-[1.35]",
  "tw:text-ellipsis tw:whitespace-nowrap",
].join(" ");
const S3_TILE_SUB = "aa-s3-tile-sub tw:text-muted tw:text-[.74rem] tw:leading-[1.35] tw:[.aa-s3-tile-warn_&]:text-warn";
const S3_TILES = [
  "aa-s3-tiles tw:grid tw:grid-cols-[repeat(2,minmax(0,1fr))] tw:gap-2",
  "tw:[@container_aa-s3-panel_(min-width:620px)]:grid-cols-[repeat(4,minmax(0,1fr))]",
].join(" ");
const S3_DGROUP = [
  "aa-s3-dgroup tw:min-w-0 tw:overflow-hidden tw:border tw:border-line tw:rounded-[10px] tw:bg-surface",
  "tw:[&_>_header]:flex tw:[&_>_header]:items-center tw:[&_>_header]:justify-between",
  "tw:[&_>_header]:gap-2 tw:[&_>_header]:py-[7px] tw:[&_>_header]:px-3.5 tw:[&_>_header]:border-b",
  "tw:[&_>_header]:border-b-line tw:[&_>_header]:bg-paper tw:[&_h3]:flex tw:[&_h3]:items-center",
  "tw:[&_h3]:gap-[7px] tw:[&_h3]:m-0 tw:[&_h3]:text-muted tw:[&_h3]:text-[.7rem]",
  "tw:[&_h3]:font-semibold tw:[&_h3]:[letter-spacing:.07em] tw:[&_h3]:uppercase",
  "tw:[&_h3_svg]:text-accent",
].join(" ");
const S3_ADVICE = [
  "aa-s3-advice tw:flex tw:gap-2.5 tw:py-2.5 tw:px-3.5 tw:border-t tw:border-t-line tw:first:border-t-0",
  "tw:[:where(&).aa-s3-advice-warn]:[background:color-mix(in_srgb,var(--warn)_6%,var(--surface))]",
].join(" ");
const S3_ADVICE_ICON = "aa-s3-advice-icon tw:flex-none tw:mt-0.5 tw:text-accent tw:[.aa-s3-advice-warn_&]:text-warn";
const S3_ADVICE_FIX = [
  "aa-s3-advice-fix tw:[&_>_summary]:w-fit tw:[&_>_summary]:text-accent tw:[&_>_summary]:text-[.78rem]",
  "tw:[&_>_summary]:cursor-pointer tw:[&[open]_>_summary]:mb-1",
].join(" ");
const S3_COUNT = [
  "aa-s3-count tw:min-w-[1.6em] tw:py-0 tw:px-1.5 tw:rounded-[99px] tw:bg-paper-2 tw:text-muted",
  "tw:text-[.72rem] tw:text-center",
].join(" ");
const S3_CONSOLE = [
  "aa-s3-console tw:inline-flex tw:items-center tw:gap-1 tw:text-accent tw:text-[.78rem]",
  "tw:no-underline tw:hover:underline",
].join(" ");
const S3_USE_TABS = [
  "aa-s3-use-tabs tw:flex tw:flex-wrap tw:gap-1 tw:[&_button]:py-0.5 tw:[&_button]:px-2.5",
  "tw:[&_button]:border tw:[&_button]:border-line-2 tw:[&_button]:rounded-[99px]",
  "tw:[&_button]:[background:none] tw:[&_button]:text-muted tw:[&_button]:text-[.78rem]",
  "tw:[&_button]:cursor-pointer tw:[&_button.aa-on]:border-ink tw:[&_button.aa-on]:bg-ink",
  "tw:[&_button.aa-on]:text-page",
].join(" ");
const S3_WHEN = [
  "aa-s3-when tw:relative tw:flex tw:flex-wrap tw:items-baseline tw:gap-[2px_10px] tw:py-[5px] tw:px-0",
  "tw:text-[.84rem] tw:[&::before]:[content:''] tw:[&::before]:absolute tw:[&::before]:top-[11px]",
  "tw:[&::before]:-left-[19px] tw:[&::before]:w-2.5 tw:[&::before]:h-2.5 tw:[&::before]:rounded-[50%]",
  "tw:[&::before]:border-2 tw:[&::before]:border-surface tw:[&::before]:bg-muted",
  "tw:[&::before]:[box-shadow:0_0_0_1px_var(--line-2)]",
  "tw:[:where(&).aa-s3-when-warn::before]:[box-shadow:0_0_0_2px_var(--warn)]",
  "tw:[:where(&).aa-s3-when-ok::before]:[box-shadow:0_0_0_2px_var(--ok)]",
].join(" ");
const S3_WHEN_NEXT = [
  "aa-s3-when-next tw:[&:is(html_*)::before]:bg-surface",
  "tw:[&:is(html_*)::before]:[box-shadow:0_0_0_2px_var(--muted)]",
].join(" ");
const S3_WHEN_LABEL = "aa-s3-when-label tw:[.aa-s3-when-now_&]:text-accent tw:text-ink tw:font-semibold";
const S3_LIFE = [
  "aa-s3-life tw:relative tw:m-0 tw:pt-2.5 tw:pr-3.5 tw:pb-2.5 tw:pl-8.5 tw:list-none",
  "tw:[&::before]:[content:''] tw:[&::before]:absolute tw:[&::before]:top-4.5 tw:[&::before]:bottom-4.5",
  "tw:[&::before]:left-[19px] tw:[&::before]:border-l-2 tw:[&::before]:border-l-line-2",
].join(" ");
const S3_WHEN_NOW = [
  "aa-s3-when-now tw:[&:is(html_*)::before]:bg-accent",
  "tw:[&:is(html_*)::before]:[box-shadow:0_0_0_3px_var(--accent-soft)]",
].join(" ");
const S3_DV = [
  "aa-s3-dv tw:flex tw:flex-wrap tw:items-baseline tw:gap-[0_10px] tw:text-ink tw:text-[.84rem]",
  "tw:leading-[22px] tw:[overflow-wrap:anywhere] tw:[&_code]:[font:.8rem/22px_var(--mono)]",
  "tw:[&_code]:[font-feature-settings:'calt'_0,'liga'_0] tw:[&_code]:[word-break:break-all]",
  "tw:[.aa-s3-d-warn_&::before]:[content:''] tw:[.aa-s3-d-warn_&::before]:flex-none",
  "tw:[.aa-s3-d-warn_&::before]:[align-self:center] tw:[.aa-s3-d-warn_&::before]:-mr-1",
  "tw:[.aa-s3-d-warn_&::before]:w-[7px] tw:[.aa-s3-d-warn_&::before]:h-[7px]",
  "tw:[.aa-s3-d-warn_&::before]:rounded-[50%] tw:[.aa-s3-d-ok_&::before]:[content:'']",
  "tw:[.aa-s3-d-ok_&::before]:flex-none tw:[.aa-s3-d-ok_&::before]:[align-self:center]",
  "tw:[.aa-s3-d-ok_&::before]:-mr-1 tw:[.aa-s3-d-ok_&::before]:w-[7px]",
  "tw:[.aa-s3-d-ok_&::before]:h-[7px] tw:[.aa-s3-d-ok_&::before]:rounded-[50%]",
  "tw:[.aa-s3-d-ok_&::before]:bg-ok tw:[.aa-s3-d-warn_&::before]:bg-warn",
].join(" ");
const S3_DROW = [
  "aa-s3-drow tw:contents tw:[&_>_dt]:m-0 tw:[&_>_dt]:py-2 tw:[&_>_dt]:px-3.5 tw:[&_>_dt]:border-t",
  "tw:[&_>_dt]:border-t-line tw:[&_>_dd]:m-0 tw:[&_>_dd]:py-2 tw:[&_>_dd]:px-3.5 tw:[&_>_dd]:border-t",
  "tw:[&_>_dd]:border-t-line tw:[&:first-child_>_:is(dt,dd)]:border-t-0 tw:[&_>_dt]:text-muted",
  "tw:[&_>_dt]:text-[.84rem] tw:[&_>_dt]:leading-[22px] tw:[&_>_dd]:flex tw:[&_>_dd]:items-start",
  "tw:[&_>_dd]:gap-2 tw:[&_>_dd]:min-w-0 tw:[@media(max-width:520px)]:[&_>_dd]:pt-0",
  "tw:[@media(max-width:520px)]:[&_>_dd]:border-t-0",
].join(" ");
const S3_DLIST = [
  "aa-s3-dlist tw:grid tw:grid-cols-[8.5rem_minmax(0,1fr)] tw:m-0",
  "tw:[@media(max-width:520px)]:grid-cols-[minmax(0,1fr)]",
].join(" ");
const S3_DNOTE = "aa-s3-dnote tw:m-0 tw:py-[9px] tw:px-3.5 tw:text-muted tw:text-[.84rem]";
const S3_PAIRS = [
  "aa-s3-pairs tw:flex tw:flex-wrap tw:gap-1.5 tw:m-0 tw:py-2.5 tw:px-3.5 tw:list-none",
  "tw:[&_li]:inline-flex tw:[&_li]:max-w-full tw:[&_li]:overflow-hidden tw:[&_li]:border",
  "tw:[&_li]:border-line-2 tw:[&_li]:rounded-md tw:[&_li]:[font:.76rem/1.5_var(--mono)]",
  "tw:[&_li]:[font-feature-settings:'calt'_0,'liga'_0]",
].join(" ");
const S3_PK = [
  "aa-s3-pk tw:[flex:0_0_auto] tw:max-w-[18em] tw:py-0.5 tw:px-2 tw:bg-paper-2 tw:text-muted",
  "tw:[overflow-wrap:anywhere]",
].join(" ");

const ICON_SIZE = 15;
const TILE_ICON_SIZE = 17;

const TILE_ICONS: Record<string, LucideIcon> = {
  size: HardDrive,
  class: Layers,
  cost: CircleDollarSign,
  lock: ShieldCheck,
};

const GROUP_ICONS: Record<string, LucideIcon> = {
  "What it is": FileText,
  "How S3 keeps it": Database,
  "How it's protected": Lock,
};

type Highlighter = typeof import("../../code/highlight");

let highlighterLoading: Promise<Highlighter> | null = null;

/** Python in colour once the highlighter is in (import(), shared with the Code tab); shell lines stay plain. */
function useCodeLines(code: string, language: string): Piece[][] {
  const [highlighter, setHighlighter] = useState<{ module: Highlighter; parser: unknown } | null>(null);
  useEffect(() => {
    if (language !== "python") return;
    let isCurrent = true;
    highlighterLoading ??= import("../../code/highlight");
    highlighterLoading.then(async (module) => {
      const parser = await module.loadParser("python");
      if (isCurrent) setHighlighter({ module, parser });
    });
    return () => {
      isCurrent = false;
    };
  }, [language]);
  return useMemo(() => {
    if (!highlighter || language !== "python") return plainLines(code);
    const parser = highlighter.parser as Parameters<Highlighter["highlightLines"]>[1];
    return highlighter.module.highlightLines(code, parser);
  }, [highlighter, code, language]);
}

function CodeBlock({ code, language }: { code: string; language: string }) {
  const lines = useCodeLines(code, language);
  return (
    <div class="aa-s3-code tw:relative tw:mt-0.5">
      <pre class={CODE_LINES}>
        {lines.map((pieces, index) => (
          <span class="aa-s3-code-line" key={index}>
            {language === "shell" && index === 0 ? (
              <span class="aa-s3-prompt tw:text-muted tw:select-none">$ </span>
            ) : null}
            {pieces.map((piece, at) => (
              <span key={at} class={piece.style}>
                {piece.text}
              </span>
            ))}
            {"\n"}
          </span>
        ))}
      </pre>
      <CopyButton text={code} />
    </div>
  );
}

function TileCard({ tile }: { tile: Tile }) {
  const isUnprotected = tile.icon === "lock" && tile.tone !== "ok";
  const Icon = isUnprotected ? ShieldAlert : (TILE_ICONS[tile.icon] ?? Info);
  const toneClass = tile.tone ? ` aa-s3-tile-${tile.tone}` : "";
  return (
    <div class={`${S3_TILE}${toneClass}`}>
      <span class={S3_TILE_LABEL}>
        <Icon size={TILE_ICON_SIZE} aria-hidden="true" />
        {tile.label}
      </span>
      <span class={S3_TILE_VALUE} title={tile.value}>
        {tile.value}
      </span>
      {tile.sub ? <span class={S3_TILE_SUB}>{tile.sub}</span> : null}
    </div>
  );
}

function Tiles({ tiles }: { tiles: Tile[] }) {
  return (
    <div class={S3_TILES}>
      {tiles.map((tile) => (
        <TileCard key={tile.icon} tile={tile} />
      ))}
    </div>
  );
}

interface CardProps {
  title: string;
  icon: LucideIcon;
  aside?: ComponentChildren;
  children: ComponentChildren;
}

function Card({ title, icon: Icon, aside, children }: CardProps) {
  return (
    <section class={S3_DGROUP} aria-label={title}>
      <header>
        <h3>
          <Icon size={ICON_SIZE} aria-hidden="true" />
          {title}
        </h3>
        {aside}
      </header>
      {children}
    </section>
  );
}

function AdviceRow({ advice }: { advice: Advice }) {
  const Icon = advice.level === "warn" ? TriangleAlert : Info;
  return (
    <li class={`${S3_ADVICE} aa-s3-advice-${advice.level}`}>
      <Icon size={ICON_SIZE + 1} aria-hidden="true" class={S3_ADVICE_ICON} />
      <div class="aa-s3-advice-body tw:flex tw:flex-1 tw:flex-col tw:gap-[3px] tw:min-w-0">
        <p class="aa-s3-advice-head tw:m-0 tw:text-ink tw:text-[.86rem] tw:font-semibold">{advice.headline}</p>
        <p class="aa-s3-advice-detail tw:m-0 tw:text-muted tw:text-[.8rem] tw:leading-[1.5]">{advice.detail}</p>
        {advice.command ? (
          <details class={S3_ADVICE_FIX} open={advice.level === "warn"}>
            <summary>The command that does it</summary>
            <CodeBlock code={advice.command} language="shell" />
          </details>
        ) : null}
      </div>
    </li>
  );
}

function WorthDoing({ advice }: { advice: Advice[] }) {
  if (!advice.length) return null;
  const count = <span class={S3_COUNT}>{advice.length}</span>;
  return (
    <Card title="Worth doing" icon={Lightbulb} aside={count}>
      <ul class="aa-s3-advice-list tw:m-0 tw:p-0 tw:list-none">
        {advice.map((each) => (
          <AdviceRow key={each.headline} advice={each} />
        ))}
      </ul>
    </Card>
  );
}

function UseIt({ samples, console }: { samples: CodeSample[]; console: string }) {
  const [picked, setPicked] = useState(0);
  const sample = samples[picked] ?? samples[0];
  if (!sample) return null;
  const consoleLink = console ? (
    <a class={S3_CONSOLE} href={console} target="_blank" rel="noopener noreferrer">
      AWS console <ExternalLink size={13} aria-hidden="true" />
    </a>
  ) : null;
  return (
    <Card title="Use it" icon={Code} aside={consoleLink}>
      <div class="aa-s3-use tw:flex tw:flex-col tw:gap-2 tw:pt-2.5 tw:px-3.5 tw:pb-3">
        <div class={S3_USE_TABS} role="tablist" aria-label="Code to use it">
          {samples.map((each, index) => (
            <button
              key={each.label}
              type="button"
              role="tab"
              aria-selected={index === picked}
              class={index === picked ? "aa-on" : ""}
              onClick={() => setPicked(index)}
            >
              {each.label}
            </button>
          ))}
        </div>
        <CodeBlock code={sample.code} language={sample.language} />
        {sample.note ? (
          <p class="aa-s3-use-note tw:m-0 tw:text-muted tw:text-[.78rem] tw:leading-[1.45]">{sample.note}</p>
        ) : null}
      </div>
    </Card>
  );
}

function MomentLine({ moment }: { moment: Moment }) {
  const now = useMinuteClock();
  const relative = moment.is_future ? untilWords(moment.time, now) : changedAgo(moment.time, now);
  const toneClass = moment.tone ? ` aa-s3-when-${moment.tone}` : "";
  return (
    <li class={`${S3_WHEN}${moment.is_future ? ` ${S3_WHEN_NEXT}` : ""}${toneClass}`}>
      <span class={S3_WHEN_LABEL}>{moment.label}</span>
      <span class="aa-s3-when-time tw:text-ink tw:[font-variant-numeric:tabular-nums]">
        {dateTimeWords(moment.time)}
      </span>
      {relative ? (
        <span class="aa-s3-when-rel tw:text-muted tw:text-[.78rem] tw:[.aa-s3-when-warn_&]:text-warn">{relative}</span>
      ) : null}
    </li>
  );
}

function Moments({ moments }: { moments: Moment[] }) {
  const past = moments.filter((moment) => !moment.is_future);
  const coming = moments.filter((moment) => moment.is_future);
  return (
    <Card title="Its life" icon={History}>
      <ol class={S3_LIFE}>
        {past.map((moment) => (
          <MomentLine key={moment.label} moment={moment} />
        ))}
        <li class={`${S3_WHEN} ${S3_WHEN_NOW}`}>
          <span class={S3_WHEN_LABEL}>Now</span>
        </li>
        {coming.map((moment) => (
          <MomentLine key={moment.label} moment={moment} />
        ))}
      </ol>
    </Card>
  );
}

function Value({ fact }: { fact: Pick<DetailFact, "value" | "copies" | "time"> }) {
  const time = fact.time ? dateTimeWords(fact.time) : "";
  return (
    <span class={S3_DV}>
      {fact.copies ? <code>{fact.value}</code> : <span>{fact.value}</span>}
      {time ? <span class="aa-s3-dtime tw:text-ink tw:[font-variant-numeric:tabular-nums]">{time}</span> : null}
    </span>
  );
}

function FactRow({ fact }: { fact: Pick<DetailFact, "label" | "value" | "copies" | "time" | "hint" | "tone"> }) {
  const toneClass = fact.tone ? ` aa-s3-d-${fact.tone}` : "";
  return (
    <div class={`${S3_DROW}${toneClass}`}>
      <dt>{fact.label}</dt>
      <dd>
        <span class="aa-s3-dtext tw:flex tw:flex-1 tw:flex-col tw:gap-0.5 tw:min-w-0">
          <Value fact={fact} />
          {fact.hint ? (
            <span class="aa-s3-dhint tw:text-muted tw:text-[.78rem] tw:leading-[1.45]">{fact.hint}</span>
          ) : null}
        </span>
        {fact.copies && fact.value ? <CopyButton text={fact.value} label="" /> : null}
      </dd>
    </div>
  );
}

function ListedFacts({ entry }: { entry: BrowsedEntry }) {
  const now = useMinuteClock();
  return (
    <Card title="Where it is" icon={Fingerprint}>
      <dl class={S3_DLIST}>
        {fileFacts(entry, now).map((fact) => (
          <FactRow key={fact.label} fact={{ ...fact, copies: fact.copies ?? false, time: "", hint: "", tone: "" }} />
        ))}
      </dl>
    </Card>
  );
}

function FactGroup({ group }: { group: DetailGroup }) {
  return (
    <Card title={group.title} icon={GROUP_ICONS[group.title] ?? Info}>
      <dl class={S3_DLIST}>
        {group.facts.map((fact) => (
          <FactRow key={fact.label} fact={fact} />
        ))}
      </dl>
    </Card>
  );
}

interface PairsProps {
  title: string;
  icon: LucideIcon;
  pairs: Pair[] | null;
  empty: string;
  note?: string;
}

function Pairs({ title, icon, pairs, empty, note = "" }: PairsProps) {
  const count = pairs?.length ? <span class={S3_COUNT}>{pairs.length}</span> : null;
  return (
    <Card title={title} icon={icon} aside={count}>
      {pairs === null ? <p class={S3_DNOTE}>{note}</p> : null}
      {pairs !== null && !pairs.length ? <p class={S3_DNOTE}>{empty}</p> : null}
      {pairs?.length ? (
        <ul class={S3_PAIRS}>
          {pairs.map((pair) => (
            <li key={pair.key}>
              <span class={S3_PK}>{pair.key}</span>
              <span class="aa-s3-pv tw:min-w-0 tw:py-0.5 tw:px-2 tw:text-ink tw:[overflow-wrap:anywhere]">
                {pair.value}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </Card>
  );
}

function S3Says({ details }: { details: ObjectDetails }) {
  return (
    <>
      {details.groups.map((group) => (
        <FactGroup key={group.title} group={group} />
      ))}
      <div class="aa-s3-pairs-row tw:grid tw:grid-cols-[repeat(auto-fit,minmax(240px,1fr))] tw:gap-3">
        <Pairs
          title="Metadata"
          icon={Braces}
          pairs={details.metadata}
          empty="None: it was uploaded without x-amz-meta-* headers."
        />
        <Pairs title="Tags" icon={Tags} pairs={details.tags} empty="No tags." note={details.tags_note} />
      </div>
      <p class="aa-s3-price-note tw:-mt-1 tw:mx-0.5 tw:mb-0 tw:text-muted tw:text-[.74rem]">{details.price_note}</p>
    </>
  );
}

function detailsAddress(uri: string): string {
  return `api/s3/details?${new URLSearchParams({ uri })}`;
}

/** Calls `readAgain` when `again` moves on, not when the tab first draws. */
function useReadAgain(again: number, readAgain: () => void) {
  const seen = useRef(again);
  useEffect(() => {
    if (seen.current === again) return;
    seen.current = again;
    readAgain();
  }, [again]);
}

function Reading({ name }: { name: string }) {
  return (
    <p class={S3_READING} role="status">
      <span class={SPIN} aria-hidden="true" />
      {`Asking S3 about ${name}…`}
    </p>
  );
}

interface DetailsProps {
  entry: BrowsedEntry;
  again: number;
}

/** The Details tab (see the module's docstring). */
export function FileDetails({ entry, again }: DetailsProps) {
  const read = useRead<ObjectDetails>(detailsAddress(entry.uri));
  useReadAgain(again, read.readAgain);
  const details = read.data;
  return (
    <div class="aa-s3-details tw:flex tw:flex-col tw:gap-3 tw:min-w-0">
      {details ? <Tiles tiles={details.summary} /> : null}
      {details ? <WorthDoing advice={details.advice} /> : null}
      {details ? <UseIt samples={details.samples} console={details.console} /> : null}
      {read.reading && !details ? <Reading name={entry.name} /> : null}
      {read.error ? (
        <p class={`${STATUS} aa-bad`}>{`S3 couldn't say more about ${entry.name}: ${read.error}`}</p>
      ) : null}
      <ListedFacts entry={entry} />
      {details?.moments.some((moment) => moment.is_future) ? <Moments moments={details.moments} /> : null}
      {details ? <S3Says details={details} /> : null}
    </div>
  );
}
