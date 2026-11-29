/**
 * One file of a knowledge base, beside its Files tab's list, from GET .../file?uri=: what its state means, how it
 * went from S3 into the vector store a step at a time, its chunks in document order (a bar of their sizes, then each
 * one's text, what it repeats from the chunk before marked), its metadata file checked, and what to fix. Its question
 * box asks the file, and the whole knowledge base, a question (GET .../probe) and says where the file ranks. Text from
 * the knowledge base is drawn as text.
 */

import { useEffect, useState } from "preact/hooks";
import {
  type ChunkSummary,
  type FilePage,
  fileAddress,
  type IndexStep,
  type KbChunk,
  type KbFile,
  type KbMetadata,
  type KbPassage,
  type ProbePage,
  probeAddress,
} from "../../api/kb";
import { CopyButton } from "../../blocks/actions";
import { Findings } from "../../blocks/Shared";
import { changedAgo } from "../../lib/ago";
import { chunkBars, rankWords, splitOverlap } from "../../lib/kbPages";
import { humanSize } from "../../lib/progress";
import { useRead } from "../useRead";

const PERCENT = 100;
const BAR_PIXELS = 40;

interface PanelProps {
  kb: string;
  /** The file as the list has it, drawn while its page is read. */
  listed: KbFile;
  question: string;
  previous: KbFile | null;
  next: KbFile | null;
  onOpen: (file: KbFile | null) => void;
  onAsk: (question: string) => void;
}

function Head({
  file,
  previous,
  next,
  onOpen,
}: Omit<PanelProps, "kb" | "listed" | "question" | "onAsk"> & {
  file: KbFile;
}) {
  return (
    <div class="aa-run-panel-head">
      <span class={`aa-pill aa-tone-${file.tone}`}>{file.state_label}</span>
      <code class="aa-kb-panel-name" title={file.uri}>
        {file.name}
      </code>
      <CopyButton text={file.uri} label="Copy path" />
      <span class="aa-run-panel-nav">
        <button type="button" class="aa-ghost" disabled={!previous} onClick={() => onOpen(previous)} title="Previous">
          ‹
        </button>
        <button type="button" class="aa-ghost" disabled={!next} onClick={() => onOpen(next)} title="Next">
          ›
        </button>
        <button type="button" class="aa-ghost" onClick={() => onOpen(null)} title="Close (Esc)">
          ✕
        </button>
      </span>
    </div>
  );
}

function Facts({ file }: { file: KbFile }) {
  const facts: [string, string][] = [
    ["Size", file.size === null ? "not in S3" : humanSize(file.size)],
    ["Changed in S3", changedAgo(file.modified) || "—"],
    ["Indexed", changedAgo(file.indexed) || "never"],
    ["Data source", file.data_source],
    ["Bedrock's status", file.status || "no record"],
  ];
  return (
    <dl class="aa-run-facts">
      {facts.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Steps({ steps }: { steps: IndexStep[] }) {
  return (
    <section>
      <h3>How it was indexed</h3>
      <ol class="aa-kb-steps">
        {steps.map((step) => (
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

function chunkTitle(chunk: KbChunk): string {
  const parts = [`#${chunk.number}`];
  if (chunk.page !== null) parts.push(`p.${chunk.page}`);
  parts.push(`about ${chunk.tokens.toLocaleString()} tokens`);
  if (chunk.overlap) parts.push(`repeats ${chunk.overlap.toLocaleString()} characters`);
  return parts.join(" · ");
}

function openChunk(number: number): void {
  const chunk = document.getElementById(`aa-kb-chunk-${number}`);
  chunk?.setAttribute("open", "");
  chunk?.scrollIntoView({ block: "nearest" });
}

function ChunkBars({ chunks }: { chunks: KbChunk[] }) {
  const bars = chunkBars(chunks.map((chunk) => chunk.tokens));
  return (
    <fieldset class="aa-kb-bars" aria-label="Each chunk's size, in document order: click one to read it">
      {chunks.map((chunk, index) => (
        <button
          key={chunk.number}
          type="button"
          class="aa-kb-bar"
          style={{ height: `${Math.round((bars[index] ?? 0) * BAR_PIXELS)}px` }}
          title={chunkTitle(chunk)}
          aria-label={chunkTitle(chunk)}
          onClick={() => openChunk(chunk.number)}
        />
      ))}
    </fieldset>
  );
}

function summaryLine(summary: ChunkSummary): string {
  const count = `${summary.count}${summary.truncated ? "+" : ""} ${summary.count === 1 ? "chunk" : "chunks"}`;
  const parts = [count, `about ${summary.median_tokens.toLocaleString()} tokens each`];
  if (summary.pages.length) parts.push(`from page ${summary.pages[0]} to ${summary.pages[summary.pages.length - 1]}`);
  if (summary.coverage !== null) parts.push(`${Math.round(summary.coverage * PERCENT)}% of its text in a chunk`);
  if (summary.tiny) parts.push(`${summary.tiny} tiny`);
  if (summary.repeats) parts.push(`${summary.repeats} repeated`);
  return parts.join(" · ");
}

function Chunks({ chunks, summary }: { chunks: KbChunk[]; summary: ChunkSummary }) {
  if (!chunks.length) {
    return (
      <section>
        <h3>Its chunks</h3>
        <p class="aa-quiet">No chunks came back for it: nothing of it may be in the vector store.</p>
      </section>
    );
  }
  return (
    <section>
      <h3>{`Its chunks, in document order${summary.truncated ? ` (the first ${summary.asked})` : ""}`}</h3>
      <p class="aa-quiet aa-kb-chunk-summary">{summaryLine(summary)}</p>
      <ChunkBars chunks={chunks} />
      {summary.text_note ? <p class="aa-quiet">{`Ordered by page and overlap: ${summary.text_note}.`}</p> : null}
      {summary.outside ? (
        <p class="aa-status aa-bad">
          {`${summary.outside} passages of other files came back too: the vector store ignored the filter.`}
        </p>
      ) : null}
      <ol class="aa-kb-chunks">
        {chunks.map((chunk) => {
          const [repeated, rest] = splitOverlap(chunk.text, chunk.overlap);
          return (
            <li key={chunk.number}>
              <details id={`aa-kb-chunk-${chunk.number}`}>
                <summary>{chunkTitle(chunk)}</summary>
                <p class="aa-kb-chunk-text">
                  {repeated ? (
                    <mark class="aa-kb-repeat" title="What it repeats from the chunk before">
                      {repeated}
                    </mark>
                  ) : null}
                  {rest}
                </p>
              </details>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function valueText(value: unknown): string {
  return typeof value === "string" ? value : JSON.stringify(value);
}

function Metadata({ metadata }: { metadata: KbMetadata }) {
  if (metadata.error) return <p class="aa-status aa-bad">{`Couldn't read its metadata file: ${metadata.error}.`}</p>;
  if (!metadata.found) {
    return (
      <section>
        <h3>Its metadata file</h3>
        <p class="aa-quiet">{`It has none (${metadata.uri.split("/").pop()}), so filters on attributes never match it.`}</p>
      </section>
    );
  }
  const names = Object.keys(metadata.attributes);
  return (
    <section>
      <h3>Its metadata file</h3>
      {metadata.problems.length ? (
        <ul class="aa-kb-problems">
          {metadata.problems.map((problem) => (
            <li key={problem}>{problem}</li>
          ))}
        </ul>
      ) : null}
      {names.length ? (
        <table class="aa-kb-attributes">
          <thead>
            <tr>
              <th scope="col">Attribute</th>
              <th scope="col">Value</th>
              <th scope="col">Type</th>
            </tr>
          </thead>
          <tbody>
            {names.map((attribute) => (
              <tr key={attribute}>
                <td>
                  <code>{attribute}</code>
                  {metadata.embedded.includes(attribute) ? <span class="aa-quiet"> · embedded</span> : null}
                </td>
                <td>{valueText(metadata.attributes[attribute])}</td>
                <td class="aa-quiet">{metadata.types[attribute] ?? ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p class="aa-quiet">It holds no attributes.</p>
      )}
      <details class="aa-kb-raw">
        <summary>As written</summary>
        <pre>{metadata.text}</pre>
      </details>
    </section>
  );
}

function Passages({ passages, title }: { passages: KbPassage[]; title: string }) {
  if (!passages.length) return null;
  return (
    <details class="aa-kb-passages" open={title.startsWith("Its")}>
      <summary>{title}</summary>
      <ol>
        {passages.map((passage) => (
          <li key={`${passage.rank}|${passage.uri}`} class={passage.is_this_file ? "aa-on" : ""}>
            <span class="aa-kb-passage-head">
              {`#${passage.rank} · ${passage.name}${passage.page !== null ? ` p.${passage.page}` : ""}`}
              {passage.score !== null ? ` · score ${passage.score.toFixed(2)}` : ""}
            </span>
            <span class="aa-kb-passage-text">{passage.text}</span>
          </li>
        ))}
      </ol>
    </details>
  );
}

function Probe({ kb, uri, question }: { kb: string; uri: string; question: string }) {
  const { data, error, reading } = useRead<ProbePage>(question ? probeAddress(kb, uri, question) : null);
  if (reading) return <p class="aa-quiet">Searching the file, and the whole knowledge base, for it…</p>;
  if (error) return <p class="aa-status aa-bad">{`Couldn't ask it: ${error}`}</p>;
  if (!data) return null;
  return (
    <section class="aa-kb-probe" aria-label="What the question found">
      <p class="aa-kb-rank">
        {`Its best passage ranks ${rankWords(data.rank, data.across.length)} across the knowledge base`}
        <span class="aa-quiet">{` · ${data.inside.length} of its own passages · ${data.seconds.toFixed(1)}s`}</span>
      </p>
      <Findings block={{ kind: "findings", items: data.findings, empty: "" }} />
      <Passages passages={data.inside} title="Its own passages for the question" />
      <Passages passages={data.across} title={`The knowledge base's top ${data.across.length}`} />
    </section>
  );
}

function AskBox({ question, onAsk }: { question: string; onAsk: (question: string) => void }) {
  const [typed, setTyped] = useState(question);
  useEffect(() => setTyped(question), [question]);
  return (
    <form
      class="aa-kb-ask"
      onSubmit={(event) => {
        event.preventDefault();
        onAsk(typed.trim());
      }}
    >
      <input
        type="search"
        aria-label="A question this file should answer"
        placeholder="Ask a question this file should answer, to see whether it ranks"
        value={typed}
        onInput={(event) => setTyped(event.currentTarget.value)}
      />
      <button class="aa-ghost" type="submit" disabled={!typed.trim()}>
        Ask
      </button>
    </form>
  );
}

function Body({
  page,
  question,
  onAsk,
  kb,
}: {
  page: FilePage;
  question: string;
  onAsk: PanelProps["onAsk"];
  kb: string;
}) {
  return (
    <>
      {page.notes.map((note) => (
        <p key={note} class="aa-status aa-bad">
          {note}
        </p>
      ))}
      <Findings
        block={{
          kind: "findings",
          items: page.findings,
          empty: "Indexed, up to date and searchable: no issues found by these checks.",
        }}
      />
      {page.can_ask ? (
        <>
          <AskBox question={question} onAsk={onAsk} />
          <Probe kb={kb} uri={page.file.uri} question={question} />
        </>
      ) : null}
      <Steps steps={page.steps} />
      {page.chunks && page.chunk_summary ? <Chunks chunks={page.chunks} summary={page.chunk_summary} /> : null}
      {page.metadata ? <Metadata metadata={page.metadata} /> : null}
    </>
  );
}

/** A file beside the list: its head and facts at once, the rest once its page is read. */
export function FilePanel({ kb, listed, question, previous, next, onOpen, onAsk }: PanelProps) {
  const { data, error, reading } = useRead<FilePage>(fileAddress(kb, listed.uri));

  useEffect(() => {
    const keys = (event: KeyboardEvent) => {
      if (event.key === "Escape") onOpen(null);
    };
    document.addEventListener("keydown", keys);
    return () => document.removeEventListener("keydown", keys);
  }, [listed.uri]);

  const file = data?.file ?? listed;
  return (
    <aside class="aa-run-panel aa-kb-panel" aria-label={file.name}>
      <Head file={file} previous={previous} next={next} onOpen={onOpen} />
      <p class="aa-kb-panel-note">{file.note}</p>
      {file.reason ? <p class="aa-run-error">{file.reason}</p> : null}
      <Facts file={file} />
      <div class="aa-kb-panel-body">
        {error ? <p class="aa-status aa-bad">{`Couldn't read it: ${error}`}</p> : null}
        {reading && !data ? <p class="aa-quiet">Reading its chunks and its metadata file…</p> : null}
        {data ? <Body page={data} question={question} onAsk={onAsk} kb={kb} /> : null}
      </div>
    </aside>
  );
}
