/**
 * The Bedrock blocks' components, drawn from the JSON the server sends (bedrockTypes.ts), with no HTML from it: an
 * answer laid out from its markdown tree, a passage with the question's words marked, a link, how a file was indexed,
 * a file's chunks, code in colour, JSON to fold, a question with what came back, and a test run's questions. The
 * knowledge base page's file panel draws its steps and chunks with these too.
 */

import { ArrowDown, ArrowUp } from "lucide-preact";
import { useState } from "preact/hooks";
import { Icon } from "../ui/Icon";
import { PILL, QUIET, STATUS } from "../ui/look";
import { CopyButton, Prose } from "./actions";
import { safeHref, scoreText, shareWidth, treeMarks } from "./bedrockParts";
import type {
  AnswerBlock,
  ChunksBlock,
  CodeBlock,
  Exchange,
  ExchangeBlock,
  Hit,
  JsonBlock,
  LinkBlock,
  PassageBlock,
  ResultRow,
  ResultsBlock,
  Source,
  SourcesBlock,
  StepsBlock,
} from "./bedrockTypes";
import { JsonTree } from "./JsonTree";
import { Markdown } from "./Markdown";
import { Findings } from "./Shared";

const BK_BAR = [
  "aa-bk-bar tw:inline-block tw:w-14 tw:h-1.5 tw:rounded-[3px] tw:bg-paper-2 tw:overflow-hidden",
  "tw:align-middle tw:[&_>_span]:block tw:[&_>_span]:h-full tw:[&_>_span]:bg-accent",
].join(" ");
const BK_ANSWER = [
  "aa-bk-answer tw:py-3 tw:px-4 tw:border tw:border-line tw:border-l-3 tw:border-l-accent",
  "tw:rounded-[10px] tw:bg-surface",
].join(" ");
const BK_PASSAGE = [
  "aa-bk-passage tw:py-2.5 tw:px-3.5 tw:border tw:border-line tw:rounded-[10px] tw:bg-surface",
  "tw:[.aa-bk-passage_+_&]:mt-2",
].join(" ");
const BK_PASSAGE_HEAD = [
  "aa-bk-passage-head tw:flex tw:flex-wrap tw:items-center tw:gap-1.5 tw:mt-0 tw:mx-0 tw:mb-1",
  "tw:text-[.86rem] tw:[&_a]:text-accent",
].join(" ");
const BK_RANK = "aa-bk-rank tw:min-w-[1.6em] tw:text-muted tw:[font:600_.78rem_var(--mono)]";
const BK_META = [
  "aa-bk-meta tw:mt-0.5 tw:mx-0 tw:mb-1 tw:text-muted tw:[font:.76rem_var(--mono)]",
  "tw:[overflow-wrap:anywhere] tw:[.aa-kb-chunks_&]:m-0 tw:[.aa-kb-chunks_&]:pt-0",
  "tw:[.aa-kb-chunks_&]:px-2.5 tw:[.aa-kb-chunks_&]:pb-2",
].join(" ");
const BK_TEXT = [
  "aa-bk-text tw:m-0 tw:text-[.88rem] tw:leading-[1.6] tw:whitespace-pre-wrap",
  "tw:[overflow-wrap:anywhere] tw:[&_mark]:bg-accent-soft tw:[&_mark]:text-inherit",
  "tw:[&_mark]:rounded-xs",
].join(" ");
const BK_STEPS_BOX = [
  "aa-bk-steps-box tw:[&_h3]:mt-0 tw:[&_h3]:mx-0 tw:[&_h3]:mb-1.5 tw:[&_h3]:text-[.9rem]",
  "tw:[&_h3]:font-semibold",
].join(" ");
const KB_STEP = [
  "aa-kb-step tw:relative tw:flex tw:flex-col tw:pt-1 tw:pr-0 tw:pb-2 tw:pl-4 tw:text-[.84rem]",
  "tw:[&::before]:[content:''] tw:[&::before]:absolute tw:[&::before]:-left-1.5",
  "tw:[&::before]:top-[9px] tw:[&::before]:w-2.5 tw:[&::before]:h-2.5 tw:[&::before]:rounded-[50%]",
  "tw:[&::before]:bg-surface tw:[&::before]:border-2 tw:[&::before]:border-line-2",
  "tw:[&.aa-tone-ok::before]:bg-ok tw:[&.aa-tone-ok::before]:border-ok",
  "tw:[&.aa-tone-warn::before]:bg-warn tw:[&.aa-tone-warn::before]:border-warn",
  "tw:[&.aa-tone-bad::before]:bg-bad tw:[&.aa-tone-bad::before]:border-bad",
].join(" ");
const KB_BARS = [
  "aa-kb-bars tw:flex tw:m-0 tw:[min-inline-size:0] tw:items-end tw:gap-0.5 tw:h-12 tw:p-1 tw:border",
  "tw:border-line tw:rounded-lg tw:bg-paper",
].join(" ");
const KB_BAR = [
  "aa-kb-bar tw:[flex:1_1_0] tw:min-w-[3px] tw:max-w-7 tw:p-0 tw:border-0",
  "tw:[border-radius:2px_2px_0_0] tw:bg-accent tw:opacity-70 tw:cursor-pointer tw:hover:opacity-100",
  "tw:hover:[outline:2px_solid_var(--focus)] tw:hover:[outline-offset:1px] tw:focus-visible:opacity-100",
  "tw:focus-visible:[outline:2px_solid_var(--focus)] tw:focus-visible:[outline-offset:1px]",
  "tw:motion-reduce:[transition:none]",
].join(" ");
const BK_SPANS = [
  "aa-bk-spans tw:relative tw:h-2 tw:rounded-sm tw:bg-bad-soft tw:overflow-hidden tw:[&_i]:absolute",
  "tw:[&_i]:top-0 tw:[&_i]:bottom-0 tw:[&_i]:bg-ok tw:[&_i]:opacity-55",
].join(" ");
const BK_CHUNKS = [
  "aa-bk-chunks tw:[&_h3]:mt-0 tw:[&_h3]:mx-0 tw:[&_h3]:mb-1.5 tw:[&_h3]:text-[.9rem]",
  "tw:[&_h3]:font-semibold tw:flex tw:flex-col tw:gap-1.5",
].join(" ");
const KB_CHUNKS = [
  "aa-kb-chunks tw:flex tw:flex-col tw:m-0 tw:p-0 tw:list-none tw:border tw:border-line tw:rounded-lg",
  "tw:[&_li_+_li]:border-t tw:[&_li_+_li]:border-t-line tw:[&_summary]:py-1.5 tw:[&_summary]:px-2.5",
  "tw:[&_summary]:cursor-pointer tw:[&_summary]:text-[.8rem] tw:[&_summary]:text-muted",
  "tw:[&_details[open]_summary]:text-ink tw:[&_details[open]_summary]:font-semibold tw:[&_summary]:flex",
  "tw:[&_summary]:flex-wrap tw:[&_summary]:gap-[4px_12px]",
].join(" ");
const BK_SNIPPET = [
  "aa-bk-snippet tw:[&_mark]:bg-accent-soft tw:[&_mark]:text-inherit tw:[&_mark]:rounded-xs",
  "tw:[flex:1_1_260px] tw:min-w-0 tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap",
  "tw:text-muted tw:font-normal",
].join(" ");
const KB_CHUNK_TEXT = [
  "aa-kb-chunk-text tw:m-0 tw:pt-0 tw:px-2.5 tw:pb-2.5 tw:whitespace-pre-wrap",
  "tw:[overflow-wrap:anywhere] tw:text-[.82rem] tw:leading-[1.6] tw:[&_mark]:bg-accent-soft",
  "tw:[&_mark]:text-inherit tw:[&_mark]:rounded-xs",
].join(" ");
const BK_CODE = [
  "aa-bk-code tw:[&_h3]:mt-0 tw:[&_h3]:mx-0 tw:[&_h3]:mb-1.5 tw:[&_h3]:text-[.9rem]",
  "tw:[&_h3]:font-semibold",
].join(" ");
const BK_PRE = [
  "aa-bk-pre tw:relative tw:[&_pre]:m-0 tw:[&_pre]:py-2.5 tw:[&_pre]:px-3 tw:[&_pre]:border",
  "tw:[&_pre]:border-line tw:[&:is(html_*)_pre]:rounded-lg tw:[&_pre]:bg-paper tw:[&_pre]:overflow-auto",
  "tw:[&:is(html_*)_pre]:[font:.8rem/1.6_var(--mono)]",
].join(" ");
const TOK = [
  "aa-tok tw:[:where(&).aa-tok-jk]:[color:var(--ft-document)]",
  "tw:[:where(&).aa-tok-pf]:[color:var(--ft-document)] tw:[:where(&).aa-tok-js]:[color:var(--ft-table)]",
  "tw:[:where(&).aa-tok-jn]:[color:var(--ft-model)] tw:[:where(&).aa-tok-jl]:[color:var(--ft-image)]",
  "tw:[:where(&).aa-tok-pk]:[color:var(--ft-image)] tw:[:where(&).aa-tok-pa]:text-accent-deep",
  "tw:[:where(&).aa-tok-pc]:text-muted tw:[:where(&).aa-tok-pc]:italic",
].join(" ");
const BK_JSON = [
  "aa-bk-json tw:[&_h3]:mt-0 tw:[&_h3]:mx-0 tw:[&_h3]:mb-1.5 tw:[&_h3]:text-[.9rem]",
  "tw:[&_h3]:font-semibold tw:[&_>_summary]:cursor-pointer tw:[&_>_summary]:text-muted",
  "tw:[&_>_summary]:text-[.84rem]",
].join(" ");
const BK_SOURCE = [
  "aa-bk-source tw:border tw:border-line tw:rounded-lg tw:bg-surface tw:[.aa-bk-source_+_&]:mt-1.5",
  "tw:[&_>_summary]:flex tw:[&_>_summary]:flex-wrap tw:[&_>_summary]:items-center",
  "tw:[&_>_summary]:gap-[4px_10px] tw:[&_>_summary]:py-[7px] tw:[&_>_summary]:px-2.5",
  "tw:[&_>_summary]:cursor-pointer tw:[&_>_summary]:text-[.86rem] tw:[&_>_:not(summary)]:ml-2.5",
  "tw:[&_>_:not(summary)]:mr-2.5 tw:[&_>_:last-child]:mb-2.5",
].join(" ");
const BK_SCORE = "aa-bk-score tw:inline-flex tw:items-center tw:gap-1.5 tw:text-muted tw:[font:.76rem_var(--mono)]";
const BK_METADATA = [
  "aa-bk-metadata tw:grid tw:grid-cols-[max-content_1fr] tw:gap-[2px_12px] tw:my-1.5 tw:mx-2.5",
  "tw:text-[.78rem] tw:[&_div]:contents tw:[&_dt]:font-mono tw:[&_dd]:m-0",
  "tw:[&_dd]:[overflow-wrap:anywhere]",
].join(" ");
const BK_SOURCES = [
  "aa-bk-sources tw:[&_h4]:mt-0 tw:[&_h4]:mx-0 tw:[&_h4]:mb-1.5 tw:[&_h4]:text-muted",
  "tw:[&_h4]:text-[.72rem] tw:[&_h4]:font-semibold tw:[&_h4]:[letter-spacing:.06em] tw:[&_h4]:uppercase",
].join(" ");
const BK_EXCHANGE = [
  "aa-bk-exchange tw:flex tw:flex-col tw:gap-2.5 tw:[.aa-bk-exchange_+_&]:mt-4.5",
  "tw:[.aa-bk-exchange_+_&]:pt-4.5 tw:[.aa-bk-exchange_+_&]:border-t",
  "tw:[.aa-bk-exchange_+_&]:border-t-line",
].join(" ");
const BK_QUESTION = [
  "aa-bk-question tw:[align-self:flex-end] tw:max-w-[80%] tw:m-0 tw:py-2 tw:px-3.5",
  "tw:[border-radius:14px_14px_4px_14px] tw:bg-paper-2",
].join(" ");
const BK_RAW = [
  "aa-bk-raw tw:[&_>_summary]:cursor-pointer tw:[&_>_summary]:text-muted tw:[&_>_summary]:text-[.84rem]",
  "tw:[&_h5]:mt-2 tw:[&_h5]:mx-0 tw:[&_h5]:mb-0.5 tw:[&_h5]:text-muted tw:[&_h5]:text-[.76rem]",
].join(" ");
const BK_RESULT = [
  "aa-bk-result tw:[.aa-bk-result_+_&]:border-t tw:[.aa-bk-result_+_&]:border-t-line",
  "tw:[&_>_summary]:flex tw:[&_>_summary]:flex-wrap tw:[&_>_summary]:items-center",
  "tw:[&_>_summary]:gap-[4px_10px] tw:[&_>_summary]:py-2 tw:[&_>_summary]:px-3",
  "tw:[&_>_summary]:cursor-pointer tw:[&[open]_>_summary]:bg-paper tw:[&_>_:not(summary)]:my-2",
  "tw:[&_>_:not(summary)]:mx-3",
].join(" ");

const BAR_PIXELS = 40;
const SMALLEST_BAR = 0.04;
const RESPONSE_OPEN_LEVELS = 3;
const PERCENT = 100;

/** Text with the question's words marked. */
export function HitText({ parts }: { parts: Hit[] }) {
  return <>{parts.map((part, index) => (part.hit ? <mark key={index}>{part.text}</mark> : part.text))}</>;
}

function SourceName({ name, url }: { name: string; url: string }) {
  const href = safeHref(url);
  if (!href) return <span>{name}</span>;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" title="Open in a new tab">
      {name}
    </a>
  );
}

function ScoreBar({ share }: { share: number | null }) {
  if (share === null) return null;
  return (
    <span class={BK_BAR} aria-hidden="true">
      <span style={{ width: shareWidth(share) }} />
    </span>
  );
}

export function AnswerView({ block }: { block: AnswerBlock }) {
  return (
    <section class={BK_ANSWER} aria-label="Answer">
      <Markdown nodes={block.blocks} />
    </section>
  );
}

export function PassageView({ block }: { block: PassageBlock }) {
  const head = [block.detail, block.score === null ? "" : `score ${scoreText(block.score)}`].filter(Boolean);
  return (
    <article class={BK_PASSAGE}>
      <p class={BK_PASSAGE_HEAD}>
        <ScoreBar share={block.score_share} />
        <span class={BK_RANK}>{`#${block.rank}`}</span>
        <SourceName name={block.source} url={block.url} />
        {head.length ? <span class={QUIET}>{` · ${head.join(" · ")}`}</span> : null}
      </p>
      {block.meta ? <p class={BK_META}>{block.meta}</p> : null}
      <p class={BK_TEXT}>
        <HitText parts={block.parts} />
      </p>
    </article>
  );
}

export function LinkView({ block }: { block: LinkBlock }) {
  return (
    <p class="aa-bk-link tw:[&_a]:text-accent tw:m-0 tw:text-[.9rem]">
      <SourceName name={block.text} url={block.url} />
    </p>
  );
}

/** How something happened, a step at a time: a dot per step on a line, coloured by how it went. */
export function StepsView({ block }: { block: Pick<StepsBlock, "title" | "items"> }) {
  return (
    <section class={BK_STEPS_BOX}>
      {block.title ? <h3>{block.title}</h3> : null}
      <ol class="aa-kb-steps tw:m-0 tw:p-0 tw:list-none tw:border-l-2 tw:border-l-line-2">
        {block.items.map((step) => (
          <li key={step.step} class={`${KB_STEP} aa-tone-${step.tone || "plain"}`}>
            <span class="aa-kb-step-name tw:font-semibold">{step.step}</span>
            <span class="aa-kb-step-says">{step.says}</span>
            {step.detail ? (
              <span class="aa-kb-step-detail tw:text-muted tw:text-[.78rem] tw:[overflow-wrap:anywhere]">
                {step.detail}
              </span>
            ) : null}
          </li>
        ))}
      </ol>
    </section>
  );
}

function chunkLine(chunk: ChunksBlock["chunks"][number]): string {
  const parts = [`#${chunk.number}`];
  if (chunk.page !== null) parts.push(`p.${chunk.page}`);
  parts.push(`about ${chunk.tokens.toLocaleString()} tokens`, `${chunk.words.toLocaleString()} words`);
  if (chunk.overlap) parts.push(`repeats ${chunk.overlap.toLocaleString()} characters`);
  if (chunk.score !== null) parts.push(`score ${scoreText(chunk.score)}`);
  return parts.join(" · ");
}

function openChunk(id: string): void {
  const chunk = document.getElementById(id);
  chunk?.setAttribute("open", "");
  chunk?.scrollIntoView({ block: "nearest" });
}

function ChunkBars({ block, idPrefix }: { block: ChunksBlock; idPrefix: string }) {
  const biggest = Math.max(0, ...block.chunks.map((chunk) => chunk.tokens));
  const height = (tokens: number) => Math.round(Math.max(SMALLEST_BAR, biggest ? tokens / biggest : 0) * BAR_PIXELS);
  return (
    <fieldset class={KB_BARS} aria-label="Each chunk's size, in document order: click one to read it">
      {block.chunks.map((chunk) => (
        <button
          key={chunk.number}
          type="button"
          class={chunk.tiny ? `${KB_BAR} aa-kb-bar-tiny tw:[&]:bg-warn` : KB_BAR}
          style={{ height: `${height(chunk.tokens)}px` }}
          title={chunkLine(chunk)}
          aria-label={chunkLine(chunk)}
          onClick={() => openChunk(`${idPrefix}-${chunk.number}`)}
        />
      ))}
    </fieldset>
  );
}

function Spans({ block }: { block: ChunksBlock }) {
  if (!block.spans.length) return null;
  const covered = block.coverage === null ? "" : `, ${Math.round(block.coverage * PERCENT)}% of it in a chunk`;
  return (
    <div class={BK_SPANS} role="img" aria-label={`Where each chunk sits in the file's text${covered}`}>
      {block.spans.map(([start, end], index) => (
        <i key={index} style={{ left: shareWidth(start), width: shareWidth(Math.max(0.003, end - start)) }} />
      ))}
    </div>
  );
}

/** A file's chunks in document order: a bar of their sizes, then each folded, what it repeats marked. */
export function ChunksView({ block, idPrefix = "aa-kb-chunk" }: { block: ChunksBlock; idPrefix?: string }) {
  if (!block.chunks.length) return <p class={QUIET}>No chunks came back for it.</p>;
  return (
    <section class={BK_CHUNKS}>
      {block.title ? <h3>{block.title}</h3> : null}
      <ChunkBars block={block} idPrefix={idPrefix} />
      <Spans block={block} />
      <ol class={KB_CHUNKS}>
        {block.chunks.map((chunk) => (
          <li key={chunk.number}>
            <details id={`${idPrefix}-${chunk.number}`}>
              <summary>
                <span>{chunkLine(chunk)}</span>
                <span class={BK_SNIPPET}>{chunk.snippet}</span>
              </summary>
              <p class={KB_CHUNK_TEXT}>
                {chunk.repeated.length ? (
                  <mark
                    class="aa-kb-repeat tw:bg-accent-soft tw:text-muted"
                    title="What it repeats from the chunk before"
                  >
                    <HitText parts={chunk.repeated} />
                  </mark>
                ) : null}
                <HitText parts={chunk.rest} />
              </p>
              {chunk.meta ? <p class={BK_META}>{chunk.meta}</p> : null}
            </details>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** Code to copy, its tokens in colour. */
export function CodeView({ block }: { block: CodeBlock }) {
  return (
    <section class={BK_CODE}>
      {block.title ? <h3>{block.title}</h3> : null}
      <div class={BK_PRE}>
        <CopyButton text={block.text} />
        <pre>
          <code>
            {block.tokens.map(([text, colour], index) =>
              colour ? (
                <span key={index} class={`${TOK} aa-tok-${colour}`}>
                  {text}
                </span>
              ) : (
                text
              ),
            )}
          </code>
        </pre>
      </div>
    </section>
  );
}

export function JsonView({ block }: { block: JsonBlock }) {
  const tree = (
    <JsonTree value={block.value} openLevels={block.open_depth} marked={treeMarks(block.marks, block.notes)} />
  );
  if (block.collapsed) {
    return (
      <details class={BK_JSON}>
        <summary>{block.title || "JSON"}</summary>
        {tree}
      </details>
    );
  }
  return (
    <section class={BK_JSON}>
      {block.title ? <h3>{block.title}</h3> : null}
      {tree}
    </section>
  );
}

function SourceView({ source, isSearch }: { source: Source; isSearch: boolean }) {
  const where = [source.name, source.page === null ? "" : `p.${source.page}`].filter(Boolean).join(" · ");
  return (
    <details class={BK_SOURCE}>
      <summary>
        <span class={BK_RANK}>{source.number}</span>
        <span class="aa-bk-source-name tw:font-semibold">{where}</span>
        {isSearch && source.score !== null ? (
          <span class={BK_SCORE} title="Relevance: compare it with this search's other scores only">
            <ScoreBar share={source.score_share} />
            {scoreText(source.score, 3)}
          </span>
        ) : null}
        {source.cited_as ? <span class={PILL}>{`cited [${source.cited_as}]`}</span> : null}
        <span class={BK_SNIPPET}>
          <HitText parts={source.snippet} />
        </span>
      </summary>
      <p class={BK_TEXT}>
        <HitText parts={source.parts} />
      </p>
      {source.uri ? <p class={BK_META}>{source.uri}</p> : null}
      <dl class={BK_METADATA}>
        {source.metadata.map((line) => (
          <div key={line.key} class={line.bedrock ? QUIET : ""}>
            <dt>{line.key}</dt>
            <dd>{line.value}</dd>
          </div>
        ))}
      </dl>
      {source.no_own_metadata ? <p class={QUIET}>{source.no_own_metadata}</p> : null}
    </details>
  );
}

function Sources({ sources, isSearch }: { sources: Source[]; isSearch: boolean }) {
  if (!sources.length) {
    return isSearch ? <p class={QUIET}>No passages found.</p> : null;
  }
  const count = sources.length;
  const heading = isSearch ? `${count} ${count === 1 ? "passage" : "passages"}, best first` : "Sources";
  return (
    <section class={BK_SOURCES} aria-label={heading}>
      <h4>{heading}</h4>
      {sources.map((source) => (
        <SourceView key={`${source.number}|${source.uri}`} source={source} isSearch={isSearch} />
      ))}
    </section>
  );
}

export function SourcesView({ block }: { block: SourcesBlock }) {
  return <Sources sources={block.sources} isSearch={block.retrieve_only} />;
}

/** A question and what came back: who answered, the answer (or the passages a search found), findings, sources. */
export function ExchangeView({ exchange, withQuestion = true }: { exchange: Exchange; withQuestion?: boolean }) {
  return (
    <article class={BK_EXCHANGE}>
      {withQuestion ? <p class={BK_QUESTION}>{exchange.question}</p> : null}
      <p class="aa-bk-who tw:m-0 tw:text-[.86rem]">
        <strong>{exchange.model || (exchange.retrieve_only ? "Search" : "Answer")}</strong>
        {exchange.numbers ? <span class={QUIET}>{` · ${exchange.numbers}`}</span> : null}
      </p>
      {exchange.answer ? (
        <div class={BK_ANSWER}>
          {exchange.answer.length ? <Markdown nodes={exchange.answer} /> : <p class={QUIET}>(no answer)</p>}
        </div>
      ) : null}
      <Findings block={{ kind: "findings", items: exchange.findings, empty: "" }} />
      <Sources sources={exchange.sources} isSearch={exchange.retrieve_only} />
      <details class={BK_RAW}>
        <summary>Request and response JSON</summary>
        <h5>Request</h5>
        <JsonTree value={exchange.request} />
        <h5>Response</h5>
        <JsonTree value={exchange.response} openLevels={RESPONSE_OPEN_LEVELS} />
      </details>
    </article>
  );
}

export function ExchangeBlockView({ block }: { block: ExchangeBlock }) {
  return <ExchangeView exchange={block} />;
}

function ResultLine({ row }: { row: ResultRow }) {
  const [isOpen, setOpen] = useState(false);
  return (
    <details class={BK_RESULT} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>
        <span class={BK_RANK}>{row.number}</span>
        <span class="aa-bk-result-question tw:[flex:1_1_280px] tw:min-w-0">{row.question}</span>
        {row.change ? (
          <span
            class={row.better ? "aa-bk-up tw:text-ok tw:text-[.8rem]" : "aa-bk-down tw:[&]:text-bad tw:text-[.8rem]"}
            title="Since the last run"
          >
            <Icon of={row.better ? ArrowUp : ArrowDown} />
            {row.change}
          </span>
        ) : null}
        <span class={`${PILL} aa-tone-${row.tone}`}>{row.verdict}</span>
        <span class={QUIET}>{row.stats}</span>
      </summary>
      {row.expected ? <p class={BK_META}>{row.expected}</p> : null}
      {row.unanswered.length ? (
        <p class={row.failed ? `${STATUS} aa-bad` : QUIET}>
          <Prose parts={row.unanswered} />
        </p>
      ) : null}
      {isOpen && row.exchange ? <ExchangeView exchange={row.exchange} withQuestion={false} /> : null}
    </details>
  );
}

/** A test run's questions: a line each, opening to what came back. */
export function ResultsView({ block }: { block: ResultsBlock }) {
  return (
    <section class="aa-bk-results tw:border tw:border-line tw:rounded-[10px] tw:bg-surface" aria-label="Questions">
      {block.rows.map((row) => (
        <ResultLine key={row.number} row={row} />
      ))}
    </section>
  );
}
