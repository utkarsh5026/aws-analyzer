/**
 * The knowledge base Overview's side column, what it is at a glance beside the fixes: its syncs of the last days, how
 * it's built (each data source, how it's chunked and parsed, then the embedding model and the vector store it fills,
 * a source whose last sync failed in red and one that keeps its chunks after it's deleted in amber), and what it costs
 * before any question is asked.
 */

import type { KbCostPart, KbOverview, KbSource } from "../../api/kb";
import { monthlyMoney } from "../../lib/functionList";
import { CONNECTIONS_TAB, kbPage } from "../../lib/kbPages";
import { OV_ENTER, OV_PANEL, OV_PANEL_HEAD, QUIET } from "../look";
import { CENTER, COST_ROWS, NODE, NODE_KIND, NODE_NAME, partColour, Wire } from "../overview/Parts";
import { SyncLanes } from "./OverviewCharts";

const FAILED = "FAILED";
const DETAIL = "aa-kbo-detail tw:text-[.74rem] tw:text-muted tw:line-clamp-2 tw:[.aa-tone-bad_&]:text-bad";

function sourceTone(source: KbSource): string {
  if (source.last_status === FAILED) return "bad";
  return source.keeps_chunks ? "warn" : "";
}

function sourceWhy(source: KbSource): string {
  if (source.last_status === FAILED) return "its last sync failed";
  const parts = [source.chunking, source.parsing].filter(Boolean);
  if (source.keeps_chunks) parts.push("keeps chunks when deleted");
  return parts.join(" · ");
}

function SourceNode({ source }: { source: KbSource }) {
  const tone = sourceTone(source);
  return (
    <li
      class={`${NODE}${tone ? ` aa-tone-${tone}` : ""}`}
      title={[source.location, source.chunking, source.parsing].filter(Boolean).join("\n")}
    >
      <span class={NODE_KIND}>{`${source.kind} data source`}</span>
      <span class={NODE_NAME}>{source.name}</span>
      <span class={DETAIL}>{sourceWhy(source)}</span>
    </li>
  );
}

function embeddingWords(page: KbOverview): string {
  const { embedding_model: model, embedding_dims: dims } = page.setup;
  const short = model.split("/").pop() ?? model;
  return dims ? `${short}, ${dims.toLocaleString("en-US")} dimensions` : short || "not said";
}

/** Each data source, then what turns its chunks into vectors and where they're kept, top to bottom. */
function HowBuilt({ page }: { page: KbOverview }) {
  const { setup, sources } = page;
  const anyFailed = sources.some((source) => source.last_status === FAILED);
  return (
    <section class={`${OV_PANEL} aa-kbo-built ${OV_ENTER}`} style={{ "--aa-step": 6 }} aria-label="How it's built">
      <div class={OV_PANEL_HEAD}>
        <h2>How it's built</h2>
        <a href={kbPage(page.kb.name, CONNECTIONS_TAB)}>See its connections</a>
      </div>
      {sources.length ? (
        <ul class="tw:flex tw:flex-col tw:gap-1.5 tw:m-0 tw:p-0 tw:list-none">
          {sources.map((source) => (
            <SourceNode key={source.id} source={source} />
          ))}
        </ul>
      ) : (
        <p class={QUIET}>No data sources: it has nothing to index.</p>
      )}
      <Wire isBad={anyFailed} />
      <div class={CENTER}>
        <span class={NODE_KIND}>Embedding model</span>
        <span class="tw:font-mono tw:text-[.84rem] tw:overflow-hidden tw:text-ellipsis">{embeddingWords(page)}</span>
      </div>
      <Wire isBad={false} />
      <div class={CENTER}>
        <span class={NODE_KIND}>Vector store</span>
        <span class="tw:font-semibold">{setup.vector_store || "not said"}</span>
        {setup.store_detail ? <span class={DETAIL}>{`collection ${setup.store_detail}`}</span> : null}
      </div>
    </section>
  );
}

function costValue(part: KbCostPart): string {
  if (part.monthly !== null) return monthlyMoney(part.monthly);
  return part.per_use ? "per use" : "—";
}

function CostRow({ part, index }: { part: KbCostPart; index: number }) {
  return (
    <>
      <i style={{ background: part.monthly === null ? "var(--line-2)" : partColour(index) }} />
      <dt>
        {part.label}
        <small class="tw:block tw:text-muted tw:text-[.76rem]">{part.how}</small>
      </dt>
      <dd>{costValue(part)}</dd>
    </>
  );
}

/** What it costs a month before any question: the store's minimum, then what's paid per use. */
function Cost({ page }: { page: KbOverview }) {
  return (
    <section class={`${OV_PANEL} aa-kbo-cost ${OV_ENTER}`} style={{ "--aa-step": 7 }} aria-label="Cost">
      <div class={OV_PANEL_HEAD}>
        <h2>What it costs</h2>
        <span>{page.monthly === null ? "not estimated" : `${monthlyMoney(page.monthly)} a month, estimate`}</span>
      </div>
      <dl class={COST_ROWS}>
        {page.cost.map((part, index) => (
          <CostRow key={part.label} part={part} index={index} />
        ))}
      </dl>
      {page.monthly ? (
        <p class={`${QUIET} tw:mt-2 tw:mb-0 tw:text-[.8rem]`}>
          The store is paid around the clock, asked or not: delete the knowledge base and its collection when it's done.
        </p>
      ) : null}
    </section>
  );
}

/** The side column: the syncs (when the main chart is the files), how it's built, and its cost. */
export function OverviewSide({ page, withSyncs }: { page: KbOverview; withSyncs: boolean }) {
  return (
    <aside class="aa-kbo-side tw:flex tw:flex-col tw:gap-4 tw:min-w-0 tw:sticky tw:top-3" aria-label="At a glance">
      {withSyncs ? <SyncLanes page={page} small /> : null}
      <HowBuilt page={page} />
      <Cost page={page} />
    </aside>
  );
}
