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
import { useRead } from "../useRead";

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
    <div class="aa-s3-code">
      <pre class="aa-code-lines">
        {lines.map((pieces, index) => (
          <span class="aa-s3-code-line" key={index}>
            {language === "shell" && index === 0 ? <span class="aa-s3-prompt">$ </span> : null}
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
    <div class={`aa-s3-tile${toneClass}`}>
      <span class="aa-s3-tile-label">
        <Icon size={TILE_ICON_SIZE} aria-hidden="true" />
        {tile.label}
      </span>
      <span class="aa-s3-tile-value" title={tile.value}>
        {tile.value}
      </span>
      {tile.sub ? <span class="aa-s3-tile-sub">{tile.sub}</span> : null}
    </div>
  );
}

function Tiles({ tiles }: { tiles: Tile[] }) {
  return (
    <div class="aa-s3-tiles">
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
    <section class="aa-s3-dgroup" aria-label={title}>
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
    <li class={`aa-s3-advice aa-s3-advice-${advice.level}`}>
      <Icon size={ICON_SIZE + 1} aria-hidden="true" class="aa-s3-advice-icon" />
      <div class="aa-s3-advice-body">
        <p class="aa-s3-advice-head">{advice.headline}</p>
        <p class="aa-s3-advice-detail">{advice.detail}</p>
        {advice.command ? (
          <details class="aa-s3-advice-fix" open={advice.level === "warn"}>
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
  const count = <span class="aa-s3-count">{advice.length}</span>;
  return (
    <Card title="Worth doing" icon={Lightbulb} aside={count}>
      <ul class="aa-s3-advice-list">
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
    <a class="aa-s3-console" href={console} target="_blank" rel="noopener noreferrer">
      AWS console <ExternalLink size={13} aria-hidden="true" />
    </a>
  ) : null;
  return (
    <Card title="Use it" icon={Code} aside={consoleLink}>
      <div class="aa-s3-use">
        <div class="aa-s3-use-tabs" role="tablist" aria-label="Code to use it">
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
        {sample.note ? <p class="aa-s3-use-note">{sample.note}</p> : null}
      </div>
    </Card>
  );
}

function MomentLine({ moment }: { moment: Moment }) {
  const relative = moment.is_future ? untilWords(moment.time) : changedAgo(moment.time);
  const toneClass = moment.tone ? ` aa-s3-when-${moment.tone}` : "";
  return (
    <li class={`aa-s3-when${moment.is_future ? " aa-s3-when-next" : ""}${toneClass}`}>
      <span class="aa-s3-when-label">{moment.label}</span>
      <span class="aa-s3-when-time">{dateTimeWords(moment.time)}</span>
      {relative ? <span class="aa-s3-when-rel">{relative}</span> : null}
    </li>
  );
}

function Moments({ moments }: { moments: Moment[] }) {
  const past = moments.filter((moment) => !moment.is_future);
  const coming = moments.filter((moment) => moment.is_future);
  return (
    <Card title="Its life" icon={History}>
      <ol class="aa-s3-life">
        {past.map((moment) => (
          <MomentLine key={moment.label} moment={moment} />
        ))}
        <li class="aa-s3-when aa-s3-when-now">
          <span class="aa-s3-when-label">Now</span>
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
    <span class="aa-s3-dv">
      {fact.copies ? <code>{fact.value}</code> : <span>{fact.value}</span>}
      {time ? <span class="aa-s3-dtime">{time}</span> : null}
    </span>
  );
}

function FactRow({ fact }: { fact: Pick<DetailFact, "label" | "value" | "copies" | "time" | "hint" | "tone"> }) {
  const toneClass = fact.tone ? ` aa-s3-d-${fact.tone}` : "";
  return (
    <div class={`aa-s3-drow${toneClass}`}>
      <dt>{fact.label}</dt>
      <dd>
        <span class="aa-s3-dtext">
          <Value fact={fact} />
          {fact.hint ? <span class="aa-s3-dhint">{fact.hint}</span> : null}
        </span>
        {fact.copies && fact.value ? <CopyButton text={fact.value} label="" /> : null}
      </dd>
    </div>
  );
}

function ListedFacts({ entry }: { entry: BrowsedEntry }) {
  return (
    <Card title="Where it is" icon={Fingerprint}>
      <dl class="aa-s3-dlist">
        {fileFacts(entry).map((fact) => (
          <FactRow key={fact.label} fact={{ ...fact, copies: fact.copies ?? false, time: "", hint: "", tone: "" }} />
        ))}
      </dl>
    </Card>
  );
}

function FactGroup({ group }: { group: DetailGroup }) {
  return (
    <Card title={group.title} icon={GROUP_ICONS[group.title] ?? Info}>
      <dl class="aa-s3-dlist">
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
  const count = pairs?.length ? <span class="aa-s3-count">{pairs.length}</span> : null;
  return (
    <Card title={title} icon={icon} aside={count}>
      {pairs === null ? <p class="aa-s3-dnote">{note}</p> : null}
      {pairs !== null && !pairs.length ? <p class="aa-s3-dnote">{empty}</p> : null}
      {pairs?.length ? (
        <ul class="aa-s3-pairs">
          {pairs.map((pair) => (
            <li key={pair.key}>
              <span class="aa-s3-pk">{pair.key}</span>
              <span class="aa-s3-pv">{pair.value}</span>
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
      <div class="aa-s3-pairs-row">
        <Pairs
          title="Metadata"
          icon={Braces}
          pairs={details.metadata}
          empty="None: it was uploaded without x-amz-meta-* headers."
        />
        <Pairs title="Tags" icon={Tags} pairs={details.tags} empty="No tags." note={details.tags_note} />
      </div>
      <p class="aa-s3-price-note">{details.price_note}</p>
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
    <p class="aa-s3-reading" role="status">
      <span class="aa-spin" aria-hidden="true" />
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
    <div class="aa-s3-details">
      {details ? <Tiles tiles={details.summary} /> : null}
      {details ? <WorthDoing advice={details.advice} /> : null}
      {details ? <UseIt samples={details.samples} console={details.console} /> : null}
      {read.reading && !details ? <Reading name={entry.name} /> : null}
      {read.error ? <p class="aa-status aa-bad">{`S3 couldn't say more about ${entry.name}: ${read.error}`}</p> : null}
      <ListedFacts entry={entry} />
      {details?.moments.some((moment) => moment.is_future) ? <Moments moments={details.moments} /> : null}
      {details ? <S3Says details={details} /> : null}
    </div>
  );
}
