/**
 * One file of a knowledge base, beside its Files tab's list, from GET .../file?uri=: what its state means, how it
 * went from S3 into the vector store a step at a time, its chunks in document order (a bar of their sizes, then each
 * one's text, what it repeats from the chunk before marked), its metadata file checked, and what to fix. Its question
 * box asks the file, and the whole knowledge base, a question (GET .../probe) and says where the file ranks. Text from
 * the knowledge base is drawn as text.
 */

import { ChevronLeft, ChevronRight, Waypoints, X } from "lucide-preact";
import { useState } from "preact/hooks";
import {
  type ChunkSummary,
  type FilePage,
  fileAddress,
  type KbChunks,
  type KbFile,
  type KbMetadata,
  type KbPassage,
  type ProbePage,
  probeAddress,
} from "../../api/kb";
import { CopyButton } from "../../blocks/actions";
import { ChunksView, StepsView } from "../../blocks/Bedrock";
import { Findings } from "../../blocks/Shared";
import { changedAgo } from "../../lib/ago";
import { followFile } from "../../lib/connections";
import { isStillInS3, rankWords } from "../../lib/kbPages";
import { humanSize } from "../../lib/progress";
import { JsonText } from "../Coloured";
import { Icon } from "../Icon";
import { GHOST, PILL, QUIET, STATUS } from "../look";
import { SmallTrouble } from "../nim/Said";
import { OpenInS3 } from "../OpenInS3";
import { Waiting } from "../scenes/Scene";
import { useEscape } from "../useEscape";
import { useRead } from "../useRead";

const RUN_FACTS = [
  "aa-run-facts tw:flex tw:flex-wrap tw:gap-[4px_18px] tw:m-0 tw:text-[.82rem] tw:[&_div]:flex",
  "tw:[&_div]:gap-1.5 tw:[&_dt]:text-muted tw:[&_dd]:m-0",
].join(" ");
const KB_ATTRIBUTES = [
  "aa-kb-attributes tw:w-full tw:[border-collapse:collapse] tw:text-[.82rem] tw:[&_th]:text-left",
  "tw:[&_th]:text-muted tw:[&_th]:text-[.7rem] tw:[&_th]:font-semibold tw:[&_th]:[letter-spacing:.05em]",
  "tw:[&_th]:uppercase tw:[&_:is(th,td)]:py-1 tw:[&_:is(th,td)]:px-2 tw:[&_:is(th,td)]:border-b",
  "tw:[&_:is(th,td)]:border-b-line",
].join(" ");
const KB_RAW = [
  "aa-kb-raw tw:[&_summary]:cursor-pointer tw:[&_summary]:text-[.8rem] tw:[&_summary]:text-muted",
  "tw:[&_pre]:mt-1.5 tw:[&_pre]:mx-0 tw:[&_pre]:mb-0 tw:[&_pre]:p-2 tw:[&_pre]:rounded-md",
  "tw:[&_pre]:bg-paper tw:[&_pre]:[font:.76rem_var(--mono)] tw:[&_pre]:whitespace-pre-wrap",
  "tw:[&_pre]:[overflow-wrap:anywhere]",
].join(" ");
const KB_PASSAGES = [
  "aa-kb-passages tw:[&_summary]:cursor-pointer tw:[&_summary]:text-[.8rem] tw:[&_summary]:text-muted",
  "tw:[&_ol]:flex tw:[&_ol]:flex-col tw:[&_ol]:gap-1.5 tw:[&_ol]:mt-1.5 tw:[&_ol]:mx-0 tw:[&_ol]:mb-0",
  "tw:[&_ol]:p-0 tw:[&_ol]:list-none tw:[&_li]:flex tw:[&_li]:flex-col tw:[&_li]:gap-0.5",
  "tw:[&_li]:py-1.5 tw:[&_li]:px-2 tw:[&_li]:rounded-md tw:[&_li]:bg-surface tw:[&_li]:text-[.8rem]",
  "tw:[&_li.aa-on]:[box-shadow:inset_3px_0_0_var(--accent)]",
].join(" ");
const KB_PASSAGE_TEXT = [
  "aa-kb-passage-text tw:[display:-webkit-box] tw:[-webkit-line-clamp:4]",
  "tw:[-webkit-box-orient:vertical] tw:overflow-hidden",
].join(" ");
const KB_ASK = [
  "aa-kb-ask tw:flex tw:gap-2 tw:[&_input]:flex-1 tw:[&_input]:min-w-0 tw:[&_input]:py-[7px]",
  "tw:[&_input]:px-2.5 tw:[&_input]:border tw:[&_input]:border-line-2 tw:[&_input]:rounded-lg",
  "tw:[&_input]:bg-surface tw:[&_input]:text-ink tw:[&_input]:[font:inherit]",
  "tw:[&_input:focus-visible]:[outline:2px_solid_var(--focus)]",
  "tw:[&_input:focus-visible]:[outline-offset:1px]",
].join(" ");
const KB_PANEL = [
  "aa-kb-panel tw:[&_h3]:mt-0 tw:[&_h3]:mx-0 tw:[&_h3]:mb-1.5 tw:[&_h3]:text-[.9rem]",
  "tw:[&_h3]:font-semibold tw:flex tw:flex-col tw:gap-3 tw:min-w-0 tw:sticky tw:top-3 tw:max-h-[calc(100vh-24px)]",
  "tw:overflow-auto tw:py-4 tw:px-4.5 tw:border tw:border-line tw:rounded-xl tw:bg-surface",
  "tw:[box-shadow:0_1px_2px_rgba(43,38,34,.04),0_8px_24px_rgba(43,38,34,.05)]",
  "tw:[&_.aa-run-panel-head]:flex tw:[&_.aa-run-panel-head]:flex-wrap tw:[&_.aa-run-panel-head]:items-center",
  "tw:[&_.aa-run-panel-head]:gap-2 tw:[&_.aa-run-panel-nav]:ml-auto tw:[&_.aa-run-panel-nav]:flex",
  "tw:[&_.aa-run-panel-nav]:gap-1.5",
].join(" ");
const RUN_ERROR = [
  "aa-run-error tw:m-0 tw:py-1.5 tw:px-2.5 tw:border-l-3 tw:border-l-bad tw:bg-bad-soft tw:text-bad",
  "tw:text-[.86rem]",
].join(" ");
const KB_PANEL_BODY = [
  "aa-kb-panel-body tw:flex tw:flex-col tw:gap-3.5 tw:[&_section]:flex tw:[&_section]:flex-col",
  "tw:[&_section]:gap-1.5",
].join(" ");

const PERCENT = 100;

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
      <span class={`${PILL} aa-tone-${file.tone}`}>{file.state_label}</span>
      <code
        class="aa-kb-panel-name tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap tw:font-semibold"
        title={file.uri}
      >
        {file.name}
      </code>
      <span class="aa-run-panel-nav">
        <button
          type="button"
          class={GHOST}
          disabled={!previous}
          onClick={() => onOpen(previous)}
          title="Previous"
          aria-label="Previous"
        >
          <Icon of={ChevronLeft} alone />
        </button>
        <button
          type="button"
          class={GHOST}
          disabled={!next}
          onClick={() => onOpen(next)}
          title="Next"
          aria-label="Next"
        >
          <Icon of={ChevronRight} alone />
        </button>
        <button type="button" class={GHOST} onClick={() => onOpen(null)} title="Close (Esc)" aria-label="Close">
          <Icon of={X} alone />
        </button>
      </span>
    </div>
  );
}

/** What can be done with the file: its path to copy, the file itself in S3, and its way into the index. */
function Actions({ kb, file }: { kb: string; file: KbFile }) {
  return (
    <div class="aa-kb-panel-actions tw:flex tw:flex-wrap tw:items-center tw:gap-2 tw:text-[.85rem]">
      <CopyButton text={file.uri} label="Copy path" />
      {isStillInS3(file) ? <OpenInS3 uri={file.uri} class={GHOST} /> : null}
      <a class={`${GHOST} tw:no-underline`} href={followFile(kb, file.key)}>
        <Icon of={Waypoints} />
        Follow it into the index
      </a>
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
    <dl class={RUN_FACTS}>
      {facts.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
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

function Chunks({ chunks, summary }: { chunks: KbChunks; summary: ChunkSummary }) {
  const title = `Its chunks, in document order${summary.truncated ? ` (the first ${summary.asked})` : ""}`;
  return (
    <section>
      <h3>{chunks.chunks.length ? title : "Its chunks"}</h3>
      {chunks.chunks.length ? <p class={`${QUIET} aa-kb-chunk-summary tw:m-0`}>{summaryLine(summary)}</p> : null}
      {summary.text_note ? <p class={QUIET}>{`Ordered by page and overlap: ${summary.text_note}.`}</p> : null}
      {summary.outside ? (
        <SmallTrouble class={STATUS}>
          {`${summary.outside} passages of other files came back too: the vector store ignored the filter.`}
        </SmallTrouble>
      ) : null}
      <ChunksView block={{ ...chunks, kind: "chunks", title: "" }} />
    </section>
  );
}

function valueText(value: unknown): string {
  return typeof value === "string" ? value : JSON.stringify(value);
}

function Metadata({ metadata }: { metadata: KbMetadata }) {
  if (metadata.error)
    return <SmallTrouble class={STATUS}>{`Couldn't read its metadata file: ${metadata.error}.`}</SmallTrouble>;
  if (!metadata.found) {
    return (
      <section>
        <h3>Its metadata file</h3>
        <p
          class={QUIET}
        >{`It has none (${metadata.uri.split("/").pop()}), so filters on attributes never match it.`}</p>
      </section>
    );
  }
  const names = Object.keys(metadata.attributes);
  return (
    <section>
      <h3>Its metadata file</h3>
      {metadata.problems.length ? (
        <ul class="aa-kb-problems tw:m-0 tw:pl-4.5 tw:text-warn tw:text-[.84rem]">
          {metadata.problems.map((problem) => (
            <li key={problem}>{problem}</li>
          ))}
        </ul>
      ) : null}
      {names.length ? (
        <table class={KB_ATTRIBUTES}>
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
                  {metadata.embedded.includes(attribute) ? <span class={QUIET}> · embedded</span> : null}
                </td>
                <td>{valueText(metadata.attributes[attribute])}</td>
                <td class={QUIET}>{metadata.types[attribute] ?? ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p class={QUIET}>It holds no attributes.</p>
      )}
      <details class={KB_RAW}>
        <summary>As written</summary>
        <pre>
          <JsonText text={metadata.text} />
        </pre>
      </details>
    </section>
  );
}

function Passages({ passages, title }: { passages: KbPassage[]; title: string }) {
  if (!passages.length) return null;
  return (
    <details class={KB_PASSAGES} open={title.startsWith("Its")}>
      <summary>{title}</summary>
      <ol>
        {passages.map((passage) => (
          <li key={`${passage.rank}|${passage.uri}`} class={passage.is_this_file ? "aa-on" : ""}>
            <span class="aa-kb-passage-head tw:text-muted tw:text-[.74rem]">
              {`#${passage.rank} · ${passage.name}${passage.page !== null ? ` p.${passage.page}` : ""}`}
              {passage.score !== null ? ` · score ${passage.score.toFixed(2)}` : ""}
            </span>
            <span class={KB_PASSAGE_TEXT}>{passage.text}</span>
          </li>
        ))}
      </ol>
    </details>
  );
}

function Probe({ kb, uri, question }: { kb: string; uri: string; question: string }) {
  const { data, error, reading } = useRead<ProbePage>(question ? probeAddress(kb, uri, question) : null);
  if (reading) return <p class={QUIET}>Searching the file, and the whole knowledge base, for it…</p>;
  if (error) return <SmallTrouble class={STATUS}>{`Couldn't ask it: ${error}`}</SmallTrouble>;
  if (!data) return null;
  return (
    <section class="aa-kb-probe tw:py-2.5 tw:px-3 tw:rounded-lg tw:bg-paper" aria-label="What the question found">
      <p class="aa-kb-rank tw:m-0 tw:font-semibold tw:text-[.88rem]">
        {`Its best passage ranks ${rankWords(data.rank, data.across.length)} across the knowledge base`}
        <span class={QUIET}>{` · ${data.inside.length} of its own passages · ${data.seconds.toFixed(1)}s`}</span>
      </p>
      <Findings block={{ kind: "findings", items: data.findings, empty: "" }} />
      <Passages passages={data.inside} title="Its own passages for the question" />
      <Passages passages={data.across} title={`The knowledge base's top ${data.across.length}`} />
    </section>
  );
}

/**
 * The box that asks the file a question. It takes the address's question while it's drawn, not in an effect: one runs
 * after the box is on screen, and would erase what was typed meanwhile.
 */
function AskBox({ question, onAsk }: { question: string; onAsk: (question: string) => void }) {
  const [typed, setTyped] = useState(question);
  const [followed, setFollowed] = useState(question);
  if (followed !== question) {
    setFollowed(question);
    setTyped(question);
  }
  return (
    <form
      class={KB_ASK}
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
      <button class={GHOST} type="submit" disabled={!typed.trim()}>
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
        <SmallTrouble key={note} class={STATUS}>
          {note}
        </SmallTrouble>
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
      <StepsView block={{ title: "How it was indexed", items: page.steps }} />
      {page.chunks && page.chunk_summary ? <Chunks chunks={page.chunks} summary={page.chunk_summary} /> : null}
      {page.metadata ? <Metadata metadata={page.metadata} /> : null}
    </>
  );
}

/** A file beside the list: its head and facts at once, the rest once its page is read. */
export function FilePanel({ kb, listed, question, previous, next, onOpen, onAsk }: PanelProps) {
  const { data, error, reading } = useRead<FilePage>(fileAddress(kb, listed.uri));

  useEscape(() => onOpen(null));

  const file = data?.file ?? listed;
  return (
    <aside class={`aa-run-panel ${KB_PANEL}`} aria-label={file.name}>
      <Head file={file} previous={previous} next={next} onOpen={onOpen} />
      <Actions kb={kb} file={file} />
      <p class="aa-kb-panel-note tw:m-0 tw:text-[.86rem]">{file.note}</p>
      {file.reason ? <p class={RUN_ERROR}>{file.reason}</p> : null}
      <Facts file={file} />
      <div class={KB_PANEL_BODY}>
        {error ? <SmallTrouble class={STATUS}>{`Couldn't read it: ${error}`}</SmallTrouble> : null}
        {reading && !data ? <Waiting service="bedrock_kb">Reading its chunks and its metadata file…</Waiting> : null}
        {data ? <Body page={data} question={question} onAsk={onAsk} kb={kb} /> : null}
      </div>
    </aside>
  );
}
