/**
 * The Query tab's Pick fields side, which needs no model: which items the program wants, as a sentence filled in from the
 * table's own fields and values (NeedForm), then the query that gets them by the key that reads the least, tried on the
 * example, the index to add when no key fits, and why the other keys don't. What's asked is in the address.
 */

import { Check, KeyRound, ListFilter, Plus, X } from "lucide-preact";
import { useRef, useState } from "preact/hooks";
import type { AdvicePage, AdvisedWay, ItemsPage, TablePage } from "../../api/dynamodb";
import { ASK_COMPARISONS, comparisonReads, ITEM_GROUP, KEY_GROUP } from "../../lib/comparisons";
import {
  type AdviceNeed,
  adviceAddress,
  adviceDraft,
  advisorRoute,
  comparedWords,
  exampleNeeds,
  type FieldChoice,
  fieldChoices,
  finishedNeed,
  needsIndex,
  needWords,
  SEEN_QUERY,
  triedWords,
  wayQuery,
  wayRoute,
  whyNoAdvice,
} from "../../lib/queryAdvisor";
import { type AskMode, FIELDS_MODE, WORDS_MODE } from "../../lib/queryWriter";
import { type ItemFilter, itemsAddress, pathName, unitsWords } from "../../lib/tablePage";
import { Icon } from "../Icon";
import { CHIP, GHOST, QUIET, RUN } from "../look";
import { Trouble } from "../nim/Said";
import { OptionMenu } from "../OptionMenu";
import { Waiting } from "../scenes/Scene";
import { useRead } from "../useRead";
import { AskModes } from "./AskModes";
import { FieldPicker } from "./FieldPicker";
import { BOX, FilterRow } from "./ItemsQueryBar";
import { Part, QueryCard } from "./QueryCard";
import { BENCH, START } from "./WordsSide";
import { ASK_BOX } from "./WriterBox";
import { leaveRequest, wordsRequest } from "./writerRequest";

const EMPTY: ItemFilter = { attribute: "", op: "=", value: "" };
const DIRECTIONS = [
  {
    title: "",
    options: [
      { value: "", words: "lowest first", sign: "1 → 9" },
      { value: "1", words: "highest or newest first", sign: "9 → 1" },
    ],
  },
];
/** The comparisons by what they read, since that decides whether a key fits. */
const COMPARE = {
  groups: ASK_COMPARISONS,
  icons: { [KEY_GROUP]: KeyRound, [ITEM_GROUP]: ListFilter },
  about: comparisonReads,
  isWide: true,
  boxClass: "tw:w-73",
};
const FIELDS_SHOWN = 12;
const LINE = "tw:flex tw:flex-wrap tw:items-center tw:gap-1.5 tw:text-[.92rem]";
const JOINER = "tw:w-12 tw:flex-none tw:text-muted";
const FACTS = "tw:m-0 tw:p-0 tw:list-none tw:flex tw:flex-col tw:gap-1.5 tw:text-[.86rem] tw:leading-relaxed";
const FACT = "tw:grid tw:grid-cols-[14px_minmax(0,1fr)] tw:gap-2 tw:[&_svg]:mt-1";
const ASK_SIDE =
  "aa-qf-ask tw:sticky tw:top-[calc(var(--bar)_+_58px)] tw:flex tw:flex-col tw:gap-3 tw:min-w-0 tw:has-[[aria-expanded=true]]:z-5";

interface ConditionsProps {
  known: ItemFilter[];
  fields: FieldChoice[];
  onKnown: (known: ItemFilter[]) => void;
}

function Conditions({ known, fields, onKnown }: ConditionsProps) {
  return (
    <>
      {known.map((each, at) => (
        <div key={at} class="tw:flex tw:items-center tw:gap-1.5 tw:text-[.92rem] tw:min-w-0">
          <span class={JOINER}>{at ? "and" : "where"}</span>
          <FilterRow
            filter={each}
            what="ask"
            fields={fields}
            compare={COMPARE}
            onChange={(changed) => onKnown(known.map((other, index) => (index === at ? changed : other)))}
            onDrop={known.length > 1 ? () => onKnown(known.filter((_, index) => index !== at)) : undefined}
          />
        </div>
      ))}
    </>
  );
}

interface FieldsProps {
  fields: FieldChoice[];
  onPick: (name: string) => void;
}

/** The table's fields that aren't in the sentence yet, each a click away; the ones a key goes by first. */
function Fields({ fields, onPick }: FieldsProps) {
  return (
    <div class="aa-qf-fields tw:flex tw:flex-wrap tw:items-center tw:gap-1.5 tw:pl-13.5">
      {fields.slice(0, FIELDS_SHOWN).map((field) => (
        <button
          key={field.name}
          type="button"
          class={`${GHOST} tw:inline-flex tw:items-center tw:gap-1 tw:[&]:font-mono`}
          aria-label={`Add ${field.name}`}
          title={field.isKey ? `${field.name}: a key goes by it, so asking by it reads the least` : field.name}
          onClick={() => onPick(field.name)}
        >
          <Icon of={field.isKey ? KeyRound : Plus} size={12} />
          {field.name}
        </button>
      ))}
      <button type="button" class={`${GHOST} tw:inline-flex tw:items-center tw:gap-1`} onClick={() => onPick("")}>
        <Icon of={Plus} size={12} />
        {fields.length ? "Another field" : "Add a field"}
      </button>
    </div>
  );
}

interface FormProps {
  need: AdviceNeed;
  fields: FieldChoice[];
  isReading: boolean;
  onAsk: (need: AdviceNeed) => void;
  onMode: (mode: AskMode) => void;
}

/** The sentence: 'Get 5 items, where status is failed, in order of created, newest first'. */
function NeedForm({ need, fields, isReading, onAsk, onMode }: FormProps) {
  const [draft, setDraft] = useState<AdviceNeed>({ ...need, known: need.known.length ? need.known : [EMPTY] });
  const form = useRef<HTMLFormElement>(null);
  const problem = whyNoAdvice(draft);
  const named = new Set(draft.known.map((each) => each.attribute.trim()));
  const submit = (event: Event) => {
    event.preventDefault();
    if (!problem && !isReading) onAsk(finishedNeed(draft));
  };
  const add = (attribute: string) => {
    const kept = draft.known.filter((each) => each.attribute || each.value);
    setDraft({ ...draft, known: [...kept, { ...EMPTY, attribute }] });
    const box = attribute ? "Value to ask by" : "Attribute to ask by";
    requestAnimationFrame(() => {
      const boxes = form.current?.querySelectorAll<HTMLInputElement>(`[aria-label="${box}"]`);
      boxes?.item(boxes.length - 1)?.focus();
    });
  };
  return (
    <form ref={form} class={`${ASK_BOX} aa-ddb-need tw:[&]:gap-2.5`} aria-label="Which items" onSubmit={submit}>
      <div class={LINE}>
        <span class={JOINER}>Get</span>
        <input
          class={`${BOX} tw:w-18 tw:font-mono`}
          aria-label="How many items"
          inputMode="numeric"
          placeholder="all"
          value={draft.count}
          onInput={(event) => setDraft({ ...draft, count: event.currentTarget.value })}
        />
        <span class="tw:text-muted">items</span>
      </div>
      <Conditions known={draft.known} fields={fields} onKnown={(known) => setDraft({ ...draft, known })} />
      <Fields fields={fields.filter((field) => !named.has(field.name))} onPick={add} />
      <div class={LINE}>
        <span class={JOINER}>sort by</span>
        <FieldPicker
          class={`${BOX} tw:w-44 tw:font-mono`}
          label="Attribute to order by"
          placeholder="any order"
          none="any order"
          fields={fields}
          value={draft.order}
          onValue={(order) => setDraft({ ...draft, order })}
        />
        {draft.order ? (
          <OptionMenu
            value={draft.isDescending ? "1" : ""}
            groups={DIRECTIONS}
            boxClass="tw:w-63"
            label="Which end comes first"
            onPick={(direction) => setDraft({ ...draft, isDescending: direction === "1" })}
          />
        ) : null}
      </div>
      <div class="tw:flex tw:flex-wrap tw:items-center tw:gap-x-3 tw:gap-y-2 tw:mt-1">
        <AskModes mode={FIELDS_MODE} onPick={onMode} />
        <button
          type="submit"
          class={`${RUN} tw:ml-auto`}
          title={problem || "Tries it on your example, which reads up to about 1 MB for each key that fits"}
          disabled={Boolean(problem) || isReading}
        >
          {isReading ? "Trying…" : "Get the query"}
        </button>
      </div>
      {problem && named.size && !named.has("") ? <span class={QUIET}>{problem}</span> : null}
    </form>
  );
}

function OtherWay({ table, way }: { table: string; way: AdvisedWay }) {
  const tried = way.measured ? `${unitsWords(way.measured.read_units)} read units, ` : "";
  return (
    <li class={FACT}>
      <Icon of={Check} size={13} />
      <span>
        <strong class="tw:font-semibold">{pathName(way)}</strong>
        <span class="tw:text-muted">{` works too: ${tried}${triedWords(way)}. `}</span>
        <a href={wayRoute(table, way)}>See them</a>
      </span>
    </li>
  );
}

/** Why the query goes by the key it does: what the other keys and reading the whole table would take. */
function OtherKeys({ table, advice }: { table: string; advice: AdvicePage }) {
  const [best, ...others] = advice.ways;
  const compared = best && best.kind !== "scan" ? comparedWords(best, advice) : "";
  if (!others.length && !advice.refused.length && !compared) return null;
  return (
    <Part title={best?.kind === "scan" ? "Why no key fits" : "Why not another way"}>
      <ul class={`${FACTS} aa-ddb-others`}>
        {others.map((way) => (
          <OtherWay key={way.index} table={table} way={way} />
        ))}
        {advice.refused.map((each) => (
          <li key={each.index} class={FACT}>
            <Icon of={X} size={13} />
            <span>
              <strong class="tw:font-semibold">{pathName(each)}</strong>
              <span class="tw:text-muted">{`: ${each.why}.`}</span>
            </span>
          </li>
        ))}
        {compared ? (
          <li class={FACT}>
            <Icon of={X} size={13} />
            <span>
              <strong class="tw:font-semibold">Reading it all</strong>
              <span class="tw:text-muted">{`: ${unitsWords(advice.scan_units ?? 0)} read units. This query reads ${compared}.`}</span>
            </span>
          </li>
        ) : null}
      </ul>
    </Part>
  );
}

function Answer({ page, need, advice }: { page: TablePage; need: AdviceNeed; advice: AdvicePage }) {
  const { name, read_price: unitPrice, ttl_attribute: ttlAttribute } = page.table;
  const draft = adviceDraft(advice, name, need, unitPrice);
  const [best] = advice.ways;
  if (!draft || !best) return null;
  return (
    <QueryCard
      draft={draft}
      rowsAddress={(_, start) => itemsAddress(name, wayQuery(best), start)}
      ttlAttribute={ttlAttribute}
      indexSnippets={advice.index_snippets}
      leadsWithIndex={needsIndex(advice)}
    >
      <OtherKeys table={name} advice={advice} />
      <span class={QUIET}>
        {`Working this out used ${unitsWords(advice.spent)} read unit${advice.spent === 1 ? "" : "s"}.`}
      </span>
    </QueryCard>
  );
}

function Examples({ needs, onAsk }: { needs: AdviceNeed[]; onAsk: (need: AdviceNeed) => void }) {
  return (
    <div class="aa-qf-examples tw:flex tw:flex-wrap tw:gap-1.5">
      {needs.map((need) => (
        <button
          key={needWords(need)}
          type="button"
          class={`${CHIP} tw:[&:is(html_*)]:[font-family:inherit] tw:text-left`}
          onClick={() => onAsk(need)}
        >
          {needWords(need)}
        </button>
      ))}
    </div>
  );
}

interface FieldsSideProps {
  page: TablePage;
  need: AdviceNeed;
  hasModel: boolean;
  onMode: (mode: AskMode) => void;
}

/** The Query tab of `page`'s table, asked by picking fields. */
export function FieldsSide({ page, need, hasModel, onMode }: FieldsSideProps) {
  const { name } = page.table;
  const asked = whyNoAdvice(need) ? null : adviceAddress(name, need);
  const seen = useRead<ItemsPage>(itemsAddress(name, SEEN_QUERY));
  const advice = useRead<AdvicePage>(asked);
  const fields = fieldChoices(page.paths, seen.data);

  const ask = (next: AdviceNeed) => {
    if (adviceAddress(name, next) === asked) advice.readAgain();
    else location.hash = advisorRoute(name, next);
  };
  const goOnInWords = () => {
    leaveRequest(name, wordsRequest(name, `${needWords(need)}. `), true);
    onMode(WORDS_MODE);
  };
  const form = (
    <NeedForm key={asked ?? "new"} need={need} fields={fields} isReading={advice.reading} onAsk={ask} onMode={onMode} />
  );
  if (!asked) {
    return (
      <div class={START}>
        <div>
          <h2 class="tw:m-0 tw:text-[1.3rem] tw:font-semibold">What do you want from {name}?</h2>
          <p class="tw:mt-1 tw:mb-0 tw:text-muted tw:text-[.92rem] tw:leading-[1.55]">
            Fill in which items your code needs, with a real value as an example. It finds the key that reads the least,
            tries it, and gives you the code. No model is used.
          </p>
        </div>
        {form}
        <p class={`${QUIET} tw:m-0 tw:flex tw:items-baseline tw:gap-1.5`}>
          <Icon of={KeyRound} size={13} />
          <span>
            marks the fields this table's keys are made of. DynamoDB can go straight to items by a key, and has to read
            everything to check the rest.
          </span>
        </p>
        <Examples needs={exampleNeeds(page.paths, fields)} onAsk={ask} />
      </div>
    );
  }
  return (
    <div class={BENCH}>
      <div class={ASK_SIDE}>
        {form}
        {hasModel ? (
          <p class={`${QUIET} tw:m-0`}>
            Need totals, a join, or something these boxes can't say?{" "}
            <button type="button" class={GHOST} onClick={goOnInWords}>
              Go on in words
            </button>
          </p>
        ) : null}
      </div>
      <div class="tw:min-w-0">
        {advice.error ? <Trouble>{advice.error}</Trouble> : null}
        {!advice.data && advice.reading ? <Waiting service="dynamodb">Trying each key on your example…</Waiting> : null}
        {advice.data ? <Answer key={asked} page={page} need={need} advice={advice.data} /> : null}
      </div>
    </div>
  );
}
