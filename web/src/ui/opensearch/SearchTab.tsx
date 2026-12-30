/**
 * The Search tab of an OpenSearch store's page: ask an index a question, embedded by a Bedrock model that fits its
 * vectors, or find the documents nearest to one of its own, and see them best first with how close each is
 * (server/os_search.py), what the search says about the index, and the same search as Python. The address holds what
 * was asked, so a link or a reload asks it again; nothing is sent while typing.
 */

import { Search, X } from "lucide-preact";
import { useState } from "preact/hooks";
import type { IndexPage, PageVector, SearchHit, StorePage, StoreSearchPage } from "../../api/opensearch";
import { ScoreBar } from "../../blocks/Bedrock";
import { costWords, tookSeconds } from "../../lib/kbSearch";
import { type MenuOption, oneGroup, plainOption } from "../../lib/menu";
import {
  documentsPage,
  HIT_COUNTS,
  indexAddress,
  indexOf,
  numberWords,
  type StoreSearchAsk,
  searchAddress,
  searchAskOf,
  searchPage,
  sourceName,
  storeLabelFor,
  storePageForAction,
  vectorOf,
  whyNoQuestion,
} from "../../lib/storePage";
import { CodeCard } from "../CodeCard";
import { Icon } from "../Icon";
import { B_NOTE, GHOST, OV_ENTER, OV_PANEL, OV_PANEL_HEAD, RUN } from "../look";
import { Trouble } from "../nim/Said";
import { LabelledMenu } from "../OptionMenu";
import { Counted, Fixes, STRIP, Stat, VerdictPanel, whole } from "../overview/Parts";
import { Waiting } from "../scenes/Scene";
import { useRead } from "../useRead";
import { IndexSelect, NoIndex, OPTION } from "./parts";

const FORM = `aa-os-form ${OV_PANEL} tw:flex tw:flex-col tw:gap-3`;
const QUESTION = [
  "tw:w-full tw:py-2 tw:px-3 tw:border tw:border-line-2 tw:rounded-lg tw:bg-surface tw:text-ink",
  "tw:font-sans tw:text-[.95rem] tw:leading-[1.5]",
].join(" ");
const HIT = [
  "aa-os-hit tw:grid tw:grid-cols-[28px_minmax(0,1fr)] tw:gap-x-3 tw:py-3.5 tw:border-t tw:border-t-line",
  "tw:first:border-t-0",
].join(" ");
const RANK = [
  "tw:grid tw:place-items-center tw:w-[24px] tw:h-[24px] tw:rounded-full tw:bg-paper-2 tw:text-muted",
  "tw:font-mono tw:text-[.74rem] tw:font-semibold tw:[.aa-best_&]:bg-accent tw:[.aa-best_&]:text-surface",
].join(" ");

interface TabProps {
  page: StorePage;
  args: Record<string, string>;
  name: string;
  offered: Set<string>;
}

type Change = (changed: Partial<StoreSearchAsk>) => void;

function Like({ id, onClear }: { id: string; onClear: () => void }) {
  return (
    <p class="aa-os-like tw:flex tw:items-center tw:gap-2 tw:m-0 tw:py-1.5">
      <span>
        Documents nearest to <code>{id}</code>
      </span>
      <button type="button" class={GHOST} aria-label="Ask a question instead" onClick={onClear}>
        <Icon of={X} alone />
      </button>
    </p>
  );
}

const HIT_MENU = oneGroup([...HIT_COUNTS].sort((a, b) => Number(a) - Number(b)).map((count) => plainOption(count)));

function vectorOption(vector: PageVector): MenuOption {
  const size = vector.dimension === null ? "" : `${vector.dimension.toLocaleString("en-US")} numbers`;
  return { ...plainOption(vector.path, vector.path, size), isName: true, note: vector.similarity };
}

function modelOption(model: { id: string; label: string }, usual = ""): MenuOption {
  return { ...plainOption(model.id, model.label, model.id === usual ? "usual" : ""), note: model.id };
}

/** The options that depend on the index: its vector fields when it has several, and the models that fit the one used. */
function VectorOptions({ ask, vectors, onChange }: { ask: StoreSearchAsk; vectors: PageVector[]; onChange: Change }) {
  const field = vectorOf(vectors, ask);
  const models = field?.models ?? [];
  const unpicked = field?.usual_model ? [] : oneGroup([plainOption("", "Pick a model")]);
  return (
    <>
      {vectors.length > 1 ? (
        <LabelledMenu
          label="Vector field"
          value={field?.path ?? ""}
          groups={oneGroup(vectors.map(vectorOption))}
          onPick={(path) => onChange({ field: path, model: "" })}
        />
      ) : null}
      {(models.length > 1 || (models.length && !field?.usual_model)) && !ask.like ? (
        <LabelledMenu
          label="Embed with"
          value={ask.model || field?.usual_model || ""}
          groups={[...unpicked, ...oneGroup(models.map((model) => modelOption(model, field?.usual_model)))]}
          about={() => "It has to be the model that embedded the documents, or the results mean nothing."}
          onPick={(model) => onChange({ model })}
        />
      ) : null}
    </>
  );
}

interface FormProps {
  page: StorePage;
  name: string;
  index: string;
  asked: StoreSearchAsk;
  vectors: PageVector[];
  onAsk: (ask: StoreSearchAsk) => void;
}

function AskForm({ page, name, index, asked, vectors, onAsk }: FormProps) {
  const [ask, setAsk] = useState(asked);
  const change: Change = (changed) => setAsk({ ...ask, ...changed });
  const isEmpty = !ask.like && !ask.question.trim();
  const problem = whyNoQuestion(vectorOf(vectors, ask), ask);
  return (
    <form
      class={FORM}
      onSubmit={(event) => {
        event.preventDefault();
        if (!isEmpty && !problem) onAsk({ ...ask, question: ask.question.trim(), where: ask.where.trim() });
      }}
    >
      {ask.like ? (
        <Like id={ask.like} onClear={() => change({ like: "" })} />
      ) : (
        <input
          type="text"
          class={QUESTION}
          aria-label="Question to search for"
          placeholder="A question its documents could answer"
          value={ask.question}
          onInput={(event) => change({ question: event.currentTarget.value })}
        />
      )}
      <div class="tw:flex tw:flex-wrap tw:items-center tw:gap-[8px_16px]">
        <IndexSelect
          indexes={page.indexes.filter((each) => each.vector_fields.length)}
          value={index}
          onPick={(picked) => {
            location.hash = searchPage(name, picked);
          }}
        />
        <LabelledMenu label="Results" value={ask.k} groups={HIT_MENU} onPick={(k) => change({ k })} />
        <VectorOptions ask={ask} vectors={vectors} onChange={change} />
        <label class={`${OPTION} tw:flex-1 tw:min-w-60 tw:[&_input]:flex-1`}>
          Only where
          <input
            type="text"
            value={ask.where}
            spellcheck={false}
            placeholder="lang = en; year >= 2024"
            onInput={(event) => change({ where: event.currentTarget.value })}
          />
        </label>
        <button type="submit" class={RUN} disabled={isEmpty || Boolean(problem)}>
          <Icon of={Search} />
          Search
        </button>
      </div>
      {problem ? (
        <p class="aa-os-why tw:m-0 tw:text-[.86rem]">
          {problem} <a href={documentsPage(name, index)}>See its documents</a>
        </p>
      ) : null}
    </form>
  );
}

function Hit({ name, page, hit }: { name: string; page: StoreSearchPage; hit: SearchHit }) {
  const isSimilar = hit.similarity !== null;
  return (
    <li class={`${HIT}${hit.rank === 1 ? " aa-best" : ""}`}>
      <span class={RANK}>{hit.rank}</span>
      <div class="tw:min-w-0">
        <div class="tw:flex tw:flex-wrap tw:items-center tw:gap-2 tw:text-[.88rem]">
          <a
            class="tw:font-mono tw:font-semibold tw:[overflow-wrap:anywhere]"
            href={documentsPage(name, page.index, {}, hit.id)}
            title={hit.source || hit.id}
          >
            {hit.source ? sourceName(hit.source) : hit.id}
          </a>
          <span class="tw:ml-auto tw:inline-flex tw:items-center tw:gap-2 tw:text-muted tw:text-[.8rem]">
            <ScoreBar share={hit.share} />
            <span title={`OpenSearch's score: ${hit.score.toFixed(3)}`}>
              {isSimilar ? `${page.similarity} ${numberWords(hit.similarity)}` : `Score ${numberWords(hit.score)}`}
            </span>
          </span>
        </div>
        {hit.text ? (
          <p class="aa-os-hit-text tw:my-1 tw:text-[.9rem] tw:leading-[1.6] tw:[overflow-wrap:anywhere]">{hit.text}</p>
        ) : null}
        <p class="tw:m-0 tw:flex tw:flex-wrap tw:items-center tw:gap-x-4 tw:text-muted tw:text-[.78rem]">
          {hit.fields.map((field) => (
            <span key={field.name}>{`${field.name}: ${field.value}`}</span>
          ))}
          <a href={searchPage(name, page.index, { like: hit.id })}>More like this</a>
        </p>
      </div>
    </li>
  );
}

function Numbers({ page }: { page: StoreSearchPage }) {
  const { embedding } = page;
  return (
    <dl class={`${STRIP} ${OV_ENTER}`} style={{ "--aa-step": 1 }}>
      <Stat label="Found" tone={page.hits.length ? "" : "warn"}>
        <dd>
          <Counted value={page.hits.length} format={whole} />
          <small>{`of ${page.k} asked for`}</small>
        </dd>
      </Stat>
      <Stat label="Took">
        <dd>
          {tookSeconds(page.seconds)}
          <small>{page.took_ms === null ? "" : `${page.took_ms} ms in OpenSearch`}</small>
        </dd>
      </Stat>
      {embedding ? (
        <Stat label="Question embedded by">
          <dd class="tw:[&]:text-[1rem]">
            {embedding.model}
            <small>{embedding.cost === null ? "cost not known" : `${costWords(embedding.cost)}, estimate`}</small>
          </dd>
        </Stat>
      ) : null}
    </dl>
  );
}

function Found({ name, page, offered }: { name: string; page: StoreSearchPage; offered: Set<string> }) {
  return (
    <>
      <VerdictPanel verdict={page.verdict} findings={page.findings} links={[]} />
      <Numbers page={page} />
      {page.hits.length ? (
        <section class={`${OV_PANEL} ${OV_ENTER}`} style={{ "--aa-step": 2 }} aria-label="Nearest documents">
          <div class={OV_PANEL_HEAD}>
            <h2>Nearest documents</h2>
            <span>{page.where ? `where ${page.where}` : `by ${page.field}`}</span>
          </div>
          <ol class="tw:m-0 tw:p-0 tw:list-none">
            {page.hits.map((hit) => (
              <Hit key={hit.id} name={name} page={page} hit={hit} />
            ))}
          </ol>
        </section>
      ) : null}
      {page.findings.length ? (
        <Fixes
          findings={page.findings}
          passing={[]}
          empty=""
          pageFor={(action) => storePageForAction(action, { store: name, index: page.index })}
          labelFor={storeLabelFor}
          offered={offered}
        />
      ) : null}
      <section class={OV_PANEL} aria-label="The same search from Python">
        <div class={OV_PANEL_HEAD}>
          <h2>The same search from Python</h2>
        </div>
        <CodeCard code={page.python} language="python" name="tw:[&_pre]:max-h-none" />
      </section>
    </>
  );
}

/** The index to search: the address's, or the first with vectors; '' when none has any. */
function searchableIndex(page: StorePage, args: Record<string, string>): string {
  if (args.index) return args.index;
  const searchable = page.indexes.filter((index) => index.vector_fields.length);
  return indexOf(searchable, args);
}

/** The Search tab: what to ask, and what the address's ask found. */
export function SearchTab({ page, args, name, offered }: TabProps) {
  const index = searchableIndex(page, args);
  const asked = searchAskOf(args);
  const detail = useRead<IndexPage>(index ? indexAddress(name, index) : null);
  const vectors = detail.data?.vectors ?? [];
  const isReady = Boolean(detail.data || detail.error) && !whyNoQuestion(vectorOf(vectors, asked), asked);
  const address = isReady ? searchAddress(name, index, asked) : null;
  const read = useRead<StoreSearchPage>(address);
  if (!index) {
    return page.indexes.length ? (
      <p class={B_NOTE}>None of its indexes has a vector field, so nothing here can be searched by meaning.</p>
    ) : (
      <NoIndex page={page} />
    );
  }
  const send = (ask: StoreSearchAsk) => {
    if (searchAddress(name, index, ask) === address) read.readAgain();
    else location.hash = searchPage(name, index, ask);
  };
  return (
    <>
      <AskForm
        key={`${index} ${JSON.stringify(asked)}`}
        page={page}
        name={name}
        index={index}
        asked={asked}
        vectors={vectors}
        onAsk={send}
      />
      {read.error ? <Trouble>{read.error}</Trouble> : null}
      {read.reading ? <Waiting service="opensearch">Looking for the nearest documents…</Waiting> : null}
      {read.data && !read.reading ? <Found name={name} page={read.data} offered={offered} /> : null}
    </>
  );
}
