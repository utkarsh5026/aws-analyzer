/**
 * The Overview of an OpenSearch domain or Serverless collection: the verdict with a button to its search, its numbers
 * in one strip (the memory its vectors need against what its nodes have, on a domain), its indexes with each one's share
 * of the space and its status, and what to fix, beside how it's set up and what it costs.
 */

import { ArrowRight } from "lucide-preact";
import type { PageIndex, StoreNumbers, StorePage } from "../../api/opensearch";
import { Prose } from "../../blocks/actions";
import { countWords } from "../../lib/apiPage";
import { monthlyMoney } from "../../lib/functionList";
import { asksOf } from "../../lib/nimAnswers";
import { humanSize } from "../../lib/progress";
import { INDEXES_TAB, storeLabelFor, storePage, storePageForAction, storeVerdictLinks } from "../../lib/storePage";
import { Icon } from "../Icon";
import { B_NOTE, OV_ENTER, OV_PANEL, OV_PANEL_HEAD, QUIET } from "../look";
import { Counted, Fixes, METER, METER_FILL, STRIP, Stat, VerdictPanel } from "../overview/Parts";
import { OverviewSide } from "./OverviewSide";
import { IndexPill } from "./parts";

const PERCENT = 100;
const INDEXES_SHOWN = 8;
const INDEX = [
  "aa-os-index tw:grid tw:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_auto] tw:gap-x-5 tw:items-center tw:py-2.5 tw:px-1",
  "tw:[li+li_&]:border-t tw:[li+li_&]:border-line tw:[&]:no-underline tw:[&]:text-ink tw:hover:bg-paper",
].join(" ");

interface TabProps {
  page: StorePage;
  /** What the address calls it: its name, or a collection's ID. */
  name: string;
  offered: Set<string>;
}

const counted = (value: number) => countWords(Math.round(value));

function MemoryStat({ numbers }: { numbers: StoreNumbers }) {
  const { vector_memory: need, knn_memory: has } = numbers;
  if (need === null) return null;
  const share = has ? need / has : 0;
  return (
    <Stat label="Memory its vectors need" tone={share > 1 ? "bad" : ""}>
      <dd title="An estimate, by OpenSearch's sizing rules, every copy counted">
        <Counted value={need} format={humanSize} />
        <small>{has ? `of ${humanSize(has)}` : "estimate"}</small>
      </dd>
      {has ? (
        <div class={METER} aria-hidden="true">
          <i
            class={`${METER_FILL}${share > 1 ? " tw:[&]:bg-bad" : ""}`}
            style={{ width: `${Math.min(PERCENT, Math.max(2, share * PERCENT))}%` }}
          />
        </div>
      ) : null}
    </Stat>
  );
}

function Strip({ page }: { page: StorePage }) {
  const { numbers, cost } = page;
  return (
    <dl class={`${STRIP} ${OV_ENTER}`} style={{ "--aa-step": 1 }}>
      {numbers ? (
        <>
          <Stat label="Documents">
            <dd>
              <Counted value={numbers.documents} format={counted} />
              <small>{`in ${numbers.indexes} index${numbers.indexes === 1 ? "" : "es"}`}</small>
            </dd>
          </Stat>
          <Stat label="Without a vector" tone={numbers.missing ? "warn" : ""}>
            <dd>
              {numbers.vector_indexes ? <Counted value={numbers.missing} format={counted} /> : "—"}
              <small>{numbers.vector_indexes ? "" : "no vector field"}</small>
            </dd>
          </Stat>
          <Stat label="On disk">
            <dd>
              <Counted value={numbers.size_bytes} format={humanSize} />
            </dd>
          </Stat>
          <MemoryStat numbers={numbers} />
        </>
      ) : null}
      {cost.monthly === null ? null : (
        <Stat label="Cost a month">
          <dd title={cost.note}>
            <Counted value={cost.monthly} format={monthlyMoney} />
            <small>{page.store.is_serverless ? "at least" : "estimate"}</small>
          </dd>
        </Stat>
      )}
    </dl>
  );
}

function IndexRow({ name, index, largest }: { name: string; index: PageIndex; largest: number }) {
  const size = index.size_bytes ?? 0;
  return (
    <li>
      <a class={INDEX} href={storePage(name, INDEXES_TAB, { index: index.name })}>
        <span class="tw:min-w-0">
          <strong class="tw:block tw:font-mono tw:text-[.86rem] tw:font-semibold tw:[overflow-wrap:anywhere]">
            {index.name}
          </strong>
          <span class="tw:text-muted tw:text-[.78rem]">{index.vectors || "no vector field"}</span>
        </span>
        <span class="tw:min-w-0">
          <span class="tw:flex tw:justify-between tw:gap-3 tw:text-[.82rem]">
            <span>{index.documents === null ? "—" : `${countWords(index.documents)} documents`}</span>
            <span class="tw:text-muted">{index.size_bytes === null ? "" : humanSize(size)}</span>
          </span>
          <span class={`${METER} tw:block tw:[&]:mt-1.5`} aria-hidden="true">
            <i class={METER_FILL} style={{ width: `${largest ? (size / largest) * PERCENT : 0}%` }} />
          </span>
        </span>
        <span class="tw:flex tw:items-center tw:gap-2 tw:w-44 tw:justify-end">
          <IndexPill index={index} />
          <Icon of={ArrowRight} size={13} />
        </span>
      </a>
    </li>
  );
}

const TONE_ORDER = ["bad", "warn", "ok", "idle", ""];

/** The ones with something wrong first, then the largest. */
function byTrouble(one: PageIndex, other: PageIndex): number {
  const tones = TONE_ORDER.indexOf(one.status.tone) - TONE_ORDER.indexOf(other.status.tone);
  return tones || (other.size_bytes ?? 0) - (one.size_bytes ?? 0);
}

function Indexes({ page, name }: { page: StorePage; name: string }) {
  if (!page.indexes.length) return null;
  const largest = Math.max(...page.indexes.map((index) => index.size_bytes ?? 0));
  const shown = [...page.indexes].sort(byTrouble).slice(0, INDEXES_SHOWN);
  const more = page.indexes.length - shown.length;
  return (
    <section class={`${OV_PANEL} aa-os-indexes ${OV_ENTER}`} style={{ "--aa-step": 2 }} aria-label="Its indexes">
      <div class={OV_PANEL_HEAD}>
        <h2>What's in it</h2>
        <span>{`${page.numbers?.vector_indexes ?? 0} of ${page.indexes.length} with vectors`}</span>
      </div>
      <ul class="tw:m-0 tw:p-0 tw:list-none">
        {shown.map((index) => (
          <IndexRow key={index.name} name={name} index={index} largest={largest} />
        ))}
      </ul>
      {more ? (
        <a class="tw:block tw:mt-2 tw:text-[.84rem]" href={storePage(name, INDEXES_TAB)}>{`See the other ${more}`}</a>
      ) : null}
    </section>
  );
}

/** What couldn't be read, and why, under the numbers. */
export function Unread({ page }: { page: StorePage }) {
  return (
    <>
      {page.unread.length ? (
        <p class={`${B_NOTE} aa-b-warn aa-os-unread`}>
          <Prose parts={page.unread} />
        </p>
      ) : null}
      {page.notes.map((note) => (
        <p key={note} class={`${QUIET} tw:m-0`}>
          {note}
        </p>
      ))}
    </>
  );
}

/** The Overview, from the page read once. */
export function OverviewTab({ page, name, offered }: TabProps) {
  return (
    <>
      <VerdictPanel
        verdict={page.verdict}
        asks={asksOf(page.answers)}
        findings={page.findings}
        links={storeVerdictLinks(page, name)}
      />
      <Strip page={page} />
      <Unread page={page} />
      <Indexes page={page} name={name} />
      <div class="aa-ov-columns tw:grid tw:grid-cols-[minmax(0,1fr)_320px] tw:gap-5 tw:items-start tw:mt-1">
        <Fixes
          findings={page.findings}
          passing={page.passing}
          empty="Nothing to fix: every check passed."
          pageFor={(action) => storePageForAction(action, { store: name, index: "" })}
          labelFor={storeLabelFor}
          offered={offered}
        />
        <OverviewSide page={page} />
      </div>
    </>
  );
}
