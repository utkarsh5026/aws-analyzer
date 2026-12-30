/**
 * The Documents tab of an OpenSearch store's page: a sample of an index's documents (server/os_documents.py), narrowed by
 * a filter typed in words, with how each one's vector looks: there, missing, all zeros or a repeat of another's. The
 * verdict says what's wrong with them; a chip keeps one kind; a click opens a document whole beside the list
 * (DocumentPanel). What's asked and what's open are in the address.
 */

import { RotateCw, Search } from "lucide-preact";
import { useState } from "preact/hooks";
import type { DocumentsPage, PageDocument, StorePage, VectorCheck, VectorState } from "../../api/opensearch";
import { countWords } from "../../lib/apiPage";
import { oneGroup, plainOption } from "../../lib/menu";
import {
  type DocumentsAsk,
  documentsAddress,
  documentsAskOf,
  documentsPage,
  indexOf,
  lengthWords,
  SAMPLE_SIZES,
  STATE_WORDS,
  sourceName,
  storeLabelFor,
  storePageForAction,
} from "../../lib/storePage";
import { Icon } from "../Icon";
import { B_NOTE, GHOST, OV_PANEL, PILL, QUIET, RUN, SEG } from "../look";
import { Trouble } from "../nim/Said";
import { LabelledMenu } from "../OptionMenu";
import { Fixes, STRIP, Stat, VerdictPanel } from "../overview/Parts";
import { Waiting } from "../scenes/Scene";
import { useRead } from "../useRead";
import { DocumentPanel } from "./DocumentPanel";
import { IndexSelect, NoIndex, OPTION } from "./parts";

const SAMPLE_MENU = oneGroup(SAMPLE_SIZES.map((size) => plainOption(size, `${size} documents`)));

const FORM = `aa-os-form ${OV_PANEL} tw:flex tw:flex-wrap tw:items-center tw:gap-[8px_16px]`;
const CARD = [
  "aa-os-doc tw:relative tw:py-3 tw:px-4 tw:[&+&]:border-t tw:[&+&]:border-line tw:hover:bg-paper",
  "tw:[&.aa-on]:bg-paper-2",
].join(" ");
const OPENER = [
  "aa-os-open tw:p-0 tw:border-0 tw:bg-transparent tw:text-left tw:[font:inherit] tw:font-mono tw:text-[.82rem]",
  "tw:font-semibold tw:text-accent tw:cursor-pointer tw:[overflow-wrap:anywhere] tw:after:absolute tw:after:inset-0",
].join(" ");
const TEXT = [
  "tw:my-1 tw:text-[.88rem] tw:leading-[1.55] tw:[overflow-wrap:anywhere] tw:[display:-webkit-box]",
  "tw:[-webkit-box-orient:vertical] tw:[-webkit-line-clamp:2] tw:overflow-hidden",
].join(" ");

interface TabProps {
  page: StorePage;
  args: Record<string, string>;
  name: string;
  offered: Set<string>;
}

interface FormProps {
  page: StorePage;
  index: string;
  ask: DocumentsAsk;
  onAsk: (index: string, ask: DocumentsAsk) => void;
}

function AskForm({ page, index, ask, onAsk }: FormProps) {
  const [where, setWhere] = useState(ask.where);
  const fields = page.indexes.find((each) => each.name === index)?.vector_fields ?? [];
  const field = ask.field || (fields[0] ?? "");
  const missing = field ? `${field} is missing` : "";
  return (
    <form
      class={FORM}
      onSubmit={(event) => {
        event.preventDefault();
        onAsk(index, { ...ask, where: where.trim() });
      }}
    >
      <IndexSelect
        indexes={page.indexes}
        value={index}
        onPick={(picked) => onAsk(picked, { where: "", n: ask.n, field: "" })}
      />
      <LabelledMenu
        label="Sample"
        value={ask.n}
        groups={SAMPLE_MENU}
        about={() => "Read from the index in no order. More find rarer problems, and take longer."}
        boxClass="tw:w-60"
        onPick={(n) => onAsk(index, { ...ask, n })}
      />
      {fields.length > 1 ? (
        <LabelledMenu
          label="Vector field"
          value={field}
          groups={oneGroup(fields.map((path) => ({ ...plainOption(path), isName: true })))}
          onPick={(path) => onAsk(index, { ...ask, field: path })}
        />
      ) : null}
      <label class={`${OPTION} tw:flex-1 tw:min-w-72 tw:[&_input]:flex-1`}>
        Only where
        <input
          type="text"
          value={where}
          spellcheck={false}
          placeholder="lang = en; year >= 2024; title contains refund"
          onInput={(event) => setWhere(event.currentTarget.value)}
        />
      </label>
      {missing && ask.where !== missing ? (
        <button type="button" class={GHOST} onClick={() => onAsk(index, { ...ask, where: missing })}>
          Without a vector
        </button>
      ) : null}
      <button type="submit" class={RUN}>
        <Icon of={Search} />
        Show
      </button>
    </form>
  );
}

function StatePill({ state }: { state: VectorState }) {
  if (!state) return null;
  const { label, tone, about } = STATE_WORDS[state];
  return (
    <span class={`${PILL} aa-tone-${tone}`} title={about}>
      {label}
    </span>
  );
}

function Card({ doc, isOpen, onOpen }: { doc: PageDocument; isOpen: boolean; onOpen: () => void }) {
  return (
    <li class={`${CARD}${isOpen ? " aa-on" : ""}`}>
      <div class="tw:flex tw:items-baseline tw:gap-3">
        <button type="button" class={OPENER} aria-pressed={isOpen} title={doc.source || undefined} onClick={onOpen}>
          {doc.source ? sourceName(doc.source) : doc.id}
        </button>
        {doc.source ? <span class="tw:text-muted tw:text-[.76rem]">{doc.id}</span> : null}
        <span class="tw:ml-auto">
          <StatePill state={doc.state} />
        </span>
      </div>
      {doc.text ? <p class={TEXT}>{doc.text}</p> : null}
      <p class="tw:m-0 tw:flex tw:flex-wrap tw:gap-x-4 tw:text-muted tw:text-[.78rem]">
        {doc.fields.map((field) => (
          <span key={field.name}>{`${field.name}: ${field.value}`}</span>
        ))}
      </p>
    </li>
  );
}

function CheckStrip({ check, sampled }: { check: VectorCheck; sampled: number }) {
  const wrong = check.zeros + check.broken;
  const sizes = check.dimensions.map(([size]) => size.toLocaleString("en-US")).join(", ");
  return (
    <dl class={STRIP}>
      <Stat label="With a vector" tone={check.missing ? "warn" : ""}>
        <dd>
          {countWords(sampled - check.missing)}
          <small>{`of ${sampled} looked at`}</small>
        </dd>
      </Stat>
      <Stat label="Dimensions" tone={check.dimensions.length > 1 ? "bad" : ""}>
        <dd>{sizes || "—"}</dd>
      </Stat>
      <Stat label="Vector length">
        <dd title="Vectors all of length 1 compare the same by cosine and by inner product">
          {lengthWords(check.length_min, check.length_max)}
        </dd>
      </Stat>
      <Stat label="Repeats" tone={check.repeats ? "warn" : ""}>
        <dd>{countWords(check.repeats)}</dd>
      </Stat>
      <Stat label="Zeros or not numbers" tone={wrong ? "warn" : ""}>
        <dd>{countWords(wrong)}</dd>
      </Stat>
    </dl>
  );
}

function StateChips({ found, picked, onPick }: { found: DocumentsPage; picked: string; onPick: (s: string) => void }) {
  const states = Object.keys(found.states) as Exclude<VectorState, "">[];
  if (states.length < 2) return null;
  return (
    <fieldset class={SEG} aria-label="Show">
      <button type="button" class={picked ? "" : "aa-on"} aria-pressed={!picked} onClick={() => onPick("")}>
        All
      </button>
      {states.map((state) => (
        <button
          key={state}
          type="button"
          class={picked === state ? "aa-on" : ""}
          aria-pressed={picked === state}
          onClick={() => onPick(state)}
        >
          {`${STATE_WORDS[state].label} ${found.states[state]}`}
        </button>
      ))}
    </fieldset>
  );
}

interface FoundProps {
  found: DocumentsPage;
  name: string;
  ask: DocumentsAsk;
  open: string;
  offered: Set<string>;
  isReading: boolean;
  onAgain: () => void;
}

function Found({ found, name, ask, open, offered, isReading, onAgain }: FoundProps) {
  const [state, setState] = useState("");
  const shown = found.documents.filter((doc) => !state || doc.state === state);
  const show = (id: string) => {
    location.hash = documentsPage(name, found.index, ask, id === open ? "" : id);
  };
  return (
    <>
      <VerdictPanel verdict={found.verdict} findings={found.findings} links={[]} />
      {found.check && found.documents.length ? (
        <CheckStrip check={found.check} sampled={found.documents.length} />
      ) : null}
      <div class="tw:flex tw:items-center tw:gap-3">
        <StateChips found={found} picked={state} onPick={setState} />
        {found.where ? <span class={QUIET}>{`where ${found.where}`}</span> : null}
        <button type="button" class={`${GHOST} tw:ml-auto`} disabled={isReading} onClick={onAgain}>
          <Icon of={RotateCw} />
          {found.is_random ? "Another sample" : "Read again"}
        </button>
      </div>
      <div class={`tw:grid tw:gap-4 tw:items-start ${open ? "tw:grid-cols-[minmax(0,1fr)_400px]" : "tw:grid-cols-1"}`}>
        {shown.length ? (
          <ul class={`${OV_PANEL} aa-os-docs tw:[&]:p-0 tw:m-0 tw:list-none tw:overflow-hidden`} aria-label="Documents">
            {shown.map((doc) => (
              <Card key={doc.id} doc={doc} isOpen={doc.id === open} onOpen={() => show(doc.id)} />
            ))}
          </ul>
        ) : (
          <p class={B_NOTE}>
            {found.where ? "No document matches the filter." : "The index is empty: nothing has been put in it yet."}
          </p>
        )}
        {open ? (
          <DocumentPanel name={name} index={found.index} id={open} canSearch={found.field} onClose={() => show("")} />
        ) : null}
      </div>
      {found.findings.length ? (
        <Fixes
          findings={found.findings}
          passing={[]}
          empty=""
          pageFor={(action) => storePageForAction(action, { store: name, index: found.index })}
          labelFor={storeLabelFor}
          offered={offered}
        />
      ) : null}
    </>
  );
}

/** The Documents tab: what to look at, and the sample read. */
export function DocumentsTab({ page, args, name, offered }: TabProps) {
  const index = indexOf(page.indexes, args);
  const ask = documentsAskOf(args);
  const address = index ? documentsAddress(name, index, ask) : null;
  const read = useRead<DocumentsPage>(address);
  if (!index) return <NoIndex page={page} />;
  const send = (picked: string, next: DocumentsAsk) => {
    if (documentsAddress(name, picked, next) === address) read.readAgain();
    else location.hash = documentsPage(name, picked, next);
  };
  return (
    <>
      <AskForm key={address} page={page} index={index} ask={ask} onAsk={send} />
      {read.error ? <Trouble>{read.error}</Trouble> : null}
      {!read.data && read.reading ? <Waiting service="opensearch">Reading a sample of its documents…</Waiting> : null}
      {read.data ? (
        <Found
          key={`${index} ${ask.where}`}
          found={read.data}
          name={name}
          ask={ask}
          open={args.doc ?? ""}
          offered={offered}
          isReading={read.reading}
          onAgain={read.readAgain}
        />
      ) : null}
    </>
  );
}
