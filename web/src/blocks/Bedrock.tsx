/**
 * The Bedrock blocks' components, drawn from the JSON the server sends (bedrockTypes.ts), with no HTML from it: an
 * answer laid out from its markdown tree, a passage with the question's words marked, a link, how a file was indexed,
 * a file's chunks, code in colour, JSON to fold, a question with what came back, and a test run's questions. The
 * knowledge base page's file panel draws its steps and chunks with these too.
 */

import { ArrowDown, ArrowUp } from "lucide-preact";
import { useState } from "preact/hooks";
import { Icon } from "../ui/Icon";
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
    <span class="aa-bk-bar" aria-hidden="true">
      <span style={{ width: shareWidth(share) }} />
    </span>
  );
}

export function AnswerView({ block }: { block: AnswerBlock }) {
  return (
    <section class="aa-bk-answer" aria-label="Answer">
      <Markdown nodes={block.blocks} />
    </section>
  );
}

export function PassageView({ block }: { block: PassageBlock }) {
  const head = [block.detail, block.score === null ? "" : `score ${scoreText(block.score)}`].filter(Boolean);
  return (
    <article class="aa-bk-passage">
      <p class="aa-bk-passage-head">
        <ScoreBar share={block.score_share} />
        <span class="aa-bk-rank">{`#${block.rank}`}</span>
        <SourceName name={block.source} url={block.url} />
        {head.length ? <span class="aa-quiet">{` · ${head.join(" · ")}`}</span> : null}
      </p>
      {block.meta ? <p class="aa-bk-meta">{block.meta}</p> : null}
      <p class="aa-bk-text">
        <HitText parts={block.parts} />
      </p>
    </article>
  );
}

export function LinkView({ block }: { block: LinkBlock }) {
  return (
    <p class="aa-bk-link">
      <SourceName name={block.text} url={block.url} />
    </p>
  );
}

/** How something happened, a step at a time: a dot per step on a line, coloured by how it went. */
export function StepsView({ block }: { block: Pick<StepsBlock, "title" | "items"> }) {
  return (
    <section class="aa-bk-steps-box">
      {block.title ? <h3>{block.title}</h3> : null}
      <ol class="aa-kb-steps">
        {block.items.map((step) => (
          <li key={step.step} class={`aa-kb-step aa-tone-${step.tone || "plain"}`}>
            <span class="aa-kb-step-name">{step.step}</span>
            <span class="aa-kb-step-says">{step.says}</span>
            {step.detail ? <span class="aa-kb-step-detail">{step.detail}</span> : null}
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
    <fieldset class="aa-kb-bars" aria-label="Each chunk's size, in document order: click one to read it">
      {block.chunks.map((chunk) => (
        <button
          key={chunk.number}
          type="button"
          class={chunk.tiny ? "aa-kb-bar aa-kb-bar-tiny" : "aa-kb-bar"}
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
    <div class="aa-bk-spans" role="img" aria-label={`Where each chunk sits in the file's text${covered}`}>
      {block.spans.map(([start, end], index) => (
        <i key={index} style={{ left: shareWidth(start), width: shareWidth(Math.max(0.003, end - start)) }} />
      ))}
    </div>
  );
}

/** A file's chunks in document order: a bar of their sizes, then each folded, what it repeats marked. */
export function ChunksView({ block, idPrefix = "aa-kb-chunk" }: { block: ChunksBlock; idPrefix?: string }) {
  if (!block.chunks.length) return <p class="aa-quiet">No chunks came back for it.</p>;
  return (
    <section class="aa-bk-chunks">
      {block.title ? <h3>{block.title}</h3> : null}
      <ChunkBars block={block} idPrefix={idPrefix} />
      <Spans block={block} />
      <ol class="aa-kb-chunks">
        {block.chunks.map((chunk) => (
          <li key={chunk.number}>
            <details id={`${idPrefix}-${chunk.number}`}>
              <summary>
                <span>{chunkLine(chunk)}</span>
                <span class="aa-bk-snippet">{chunk.snippet}</span>
              </summary>
              <p class="aa-kb-chunk-text">
                {chunk.repeated.length ? (
                  <mark class="aa-kb-repeat" title="What it repeats from the chunk before">
                    <HitText parts={chunk.repeated} />
                  </mark>
                ) : null}
                <HitText parts={chunk.rest} />
              </p>
              {chunk.meta ? <p class="aa-bk-meta">{chunk.meta}</p> : null}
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
    <section class="aa-bk-code">
      {block.title ? <h3>{block.title}</h3> : null}
      <div class="aa-bk-pre">
        <CopyButton text={block.text} />
        <pre>
          <code>
            {block.tokens.map(([text, colour], index) =>
              colour ? (
                <span key={index} class={`aa-tok-${colour}`}>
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
      <details class="aa-bk-json">
        <summary>{block.title || "JSON"}</summary>
        {tree}
      </details>
    );
  }
  return (
    <section class="aa-bk-json">
      {block.title ? <h3>{block.title}</h3> : null}
      {tree}
    </section>
  );
}

function SourceView({ source, isSearch }: { source: Source; isSearch: boolean }) {
  const where = [source.name, source.page === null ? "" : `p.${source.page}`].filter(Boolean).join(" · ");
  return (
    <details class="aa-bk-source">
      <summary>
        <span class="aa-bk-rank">{source.number}</span>
        <span class="aa-bk-source-name">{where}</span>
        {isSearch && source.score !== null ? (
          <span class="aa-bk-score" title="Relevance: compare it with this search's other scores only">
            <ScoreBar share={source.score_share} />
            {scoreText(source.score, 3)}
          </span>
        ) : null}
        {source.cited_as ? <span class="aa-pill">{`cited [${source.cited_as}]`}</span> : null}
        <span class="aa-bk-snippet">
          <HitText parts={source.snippet} />
        </span>
      </summary>
      <p class="aa-bk-text">
        <HitText parts={source.parts} />
      </p>
      {source.uri ? <p class="aa-bk-meta">{source.uri}</p> : null}
      <dl class="aa-bk-metadata">
        {source.metadata.map((line) => (
          <div key={line.key} class={line.bedrock ? "aa-quiet" : ""}>
            <dt>{line.key}</dt>
            <dd>{line.value}</dd>
          </div>
        ))}
      </dl>
      {source.no_own_metadata ? <p class="aa-quiet">{source.no_own_metadata}</p> : null}
    </details>
  );
}

function Sources({ sources, isSearch }: { sources: Source[]; isSearch: boolean }) {
  if (!sources.length) {
    return isSearch ? <p class="aa-quiet">No passages found.</p> : null;
  }
  const count = sources.length;
  const heading = isSearch ? `${count} ${count === 1 ? "passage" : "passages"}, best first` : "Sources";
  return (
    <section class="aa-bk-sources" aria-label={heading}>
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
    <article class="aa-bk-exchange">
      {withQuestion ? <p class="aa-bk-question">{exchange.question}</p> : null}
      <p class="aa-bk-who">
        <strong>{exchange.model || (exchange.retrieve_only ? "Search" : "Answer")}</strong>
        {exchange.numbers ? <span class="aa-quiet">{` · ${exchange.numbers}`}</span> : null}
      </p>
      {exchange.answer ? (
        <div class="aa-bk-answer">
          {exchange.answer.length ? <Markdown nodes={exchange.answer} /> : <p class="aa-quiet">(no answer)</p>}
        </div>
      ) : null}
      <Findings block={{ kind: "findings", items: exchange.findings, empty: "" }} />
      <Sources sources={exchange.sources} isSearch={exchange.retrieve_only} />
      <details class="aa-bk-raw">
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
    <details class="aa-bk-result" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>
        <span class="aa-bk-rank">{row.number}</span>
        <span class="aa-bk-result-question">{row.question}</span>
        {row.change ? (
          <span class={row.better ? "aa-bk-up" : "aa-bk-down"} title="Since the last run">
            <Icon of={row.better ? ArrowUp : ArrowDown} />
            {row.change}
          </span>
        ) : null}
        <span class={`aa-pill aa-tone-${row.tone}`}>{row.verdict}</span>
        <span class="aa-quiet">{row.stats}</span>
      </summary>
      {row.expected ? <p class="aa-bk-meta">{row.expected}</p> : null}
      {row.unanswered.length ? (
        <p class={row.failed ? "aa-status aa-bad" : "aa-quiet"}>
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
    <section class="aa-bk-results" aria-label="Questions">
      {block.rows.map((row) => (
        <ResultLine key={row.number} row={row} />
      ))}
    </section>
  );
}
