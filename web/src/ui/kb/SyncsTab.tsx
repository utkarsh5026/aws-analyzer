/**
 * The Syncs tab of a knowledge base's page, drawn from GET /api/bedrock_kb/kbs/<kb>/syncs (server/kb_syncs.py): the
 * verdict on its history, its numbers in one strip, each data source with how many of its files are synced and the button
 * that syncs it (SyncPanel), the syncs of the days picked as dots on a lane per data source, then each of them newest first with
 * what it did and why it failed.
 */

import { RotateCw } from "lucide-preact";
import { useState } from "preact/hooks";
import type { KbSyncsPage, ListedSync } from "../../api/kb";
import type { Service } from "../../api/types";
import { ActionsContext } from "../../blocks/actions";
import { changedAgo, readAgo } from "../../lib/ago";
import { askedDays, dayLimits, dayQuery, inDays } from "../../lib/dayWindow";
import { BEDROCK_KB, kbPage, kbPageForAction, SYNCS_TAB } from "../../lib/kbPages";
import { syncEffect, syncStarted, syncsVerdictLinks } from "../../lib/kbSyncs";
import { duration } from "../../lib/progress";
import { DaysPicker, PastDays } from "../DaysPicker";
import { Icon } from "../Icon";
import { FL_STATUS, FL_STATUS_DOT } from "../listLook";
import { GHOST, OV, OV_ENTER, OV_PANEL, OV_PANEL_HEAD, QUIET } from "../look";
import { Trouble } from "../nim/Said";
import { Counted, Fixes, STRIP, Stat, VerdictPanel, whole } from "../overview/Parts";
import { Waiting } from "../scenes/Scene";
import { useRead } from "../useRead";
import { kbActions, kbFixLabel } from "./kbActions";
import { SyncLanes } from "./OverviewCharts";
import { SyncPanel } from "./SyncPanel";

/** The days whose syncs can be read: Bedrock keeps them all. */
const DAY_LIMITS = dayLimits("rolling", 30, 365);
const FIRST_SHOWN = 12;
const ROW = [
  "aa-kby-sync tw:grid tw:grid-cols-[10.5em_9em_minmax(0,1fr)_5em] tw:gap-x-3 tw:gap-y-1 tw:items-center tw:py-2.5",
  "tw:border-t tw:border-t-line tw:first:border-t-0 tw:text-[.88rem]",
].join(" ");

function Strip({ page }: { page: KbSyncsPage }) {
  const { totals, newest_sync: newest } = page;
  return (
    <dl class={`${STRIP} ${OV_ENTER}`} style={{ "--aa-step": 1 }}>
      <Stat label="Last sync" tone={newest ? newest.tone : "bad"}>
        <dd>
          {newest ? changedAgo(newest.started) : "never"}
          {newest ? <small>{newest.outcome.toLowerCase()}</small> : null}
        </dd>
      </Stat>
      <Stat label={`Syncs ${inDays({ days: page.sync_days, until: page.until })}`} tone={totals.failed ? "bad" : ""}>
        <dd>
          <Counted value={totals.ran} format={whole} />
          <small>{totals.failed ? `${whole(totals.failed)} failed` : totals.ran ? "none failed" : ""}</small>
        </dd>
      </Stat>
      <Stat label="Files they changed">
        <dd>
          <Counted value={totals.changed} format={whole} />
        </dd>
      </Stat>
      <Stat label="A sync usually takes">
        <dd>{totals.typical_seconds === null ? "—" : duration(totals.typical_seconds)}</dd>
      </Stat>
      <Stat label="Waiting for the next" tone={page.waiting ? "warn" : ""}>
        <dd>
          <Counted value={page.waiting} format={whole} />
          <small>{page.waiting === 1 ? "file" : "files"}</small>
        </dd>
      </Stat>
    </dl>
  );
}

function SyncRow({ sync, manySources }: { sync: ListedSync; manySources: boolean }) {
  return (
    <li class={ROW}>
      <span title={sync.started ?? ""}>
        {syncStarted(sync)}
        <span class="tw:block tw:text-muted tw:text-[.78rem]">{changedAgo(sync.started)}</span>
      </span>
      <span class={`${FL_STATUS} aa-tone-${sync.tone || "plain"} tw:justify-self-start`}>
        <i class={FL_STATUS_DOT} aria-hidden="true" />
        {sync.outcome}
      </span>
      <span class="tw:min-w-0">
        {syncEffect(sync)}
        {manySources ? <span class="tw:text-muted">{` · ${sync.data_source}`}</span> : null}
        {sync.reasons.map((reason) => (
          <span key={reason} class="aa-kby-reason tw:block tw:text-muted tw:text-[.82rem] tw:[overflow-wrap:anywhere]">
            {reason}
          </span>
        ))}
      </span>
      <span class="tw:text-right tw:text-muted tw:[font-variant-numeric:tabular-nums]">
        {sync.seconds === null ? "" : duration(sync.seconds)}
      </span>
    </li>
  );
}

function History({ page }: { page: KbSyncsPage }) {
  const [showsAll, setShowsAll] = useState(false);
  const { history } = page;
  const shown = showsAll ? history : history.slice(0, FIRST_SHOWN);
  const manySources = new Set(history.map((sync) => sync.data_source)).size > 1;
  const isCut = history.length >= page.most;
  return (
    <section class={`${OV_PANEL} aa-kby-history ${OV_ENTER}`} style={{ "--aa-step": 3 }} aria-label="Every sync">
      <div class={OV_PANEL_HEAD}>
        <h2>What each sync did</h2>
        <span>{isCut ? `the newest ${page.most}, times in UTC` : "newest first, times in UTC"}</span>
      </div>
      <ol class="tw:m-0 tw:p-0 tw:list-none">
        {shown.map((sync) => (
          <SyncRow key={sync.id} sync={sync} manySources={manySources} />
        ))}
      </ol>
      {shown.length < history.length ? (
        <button type="button" class={`${GHOST} tw:mt-2`} onClick={() => setShowsAll(true)}>
          {`Show all ${history.length}`}
        </button>
      ) : null}
    </section>
  );
}

interface BodyProps {
  page: KbSyncsPage;
  name: string;
  offered: Set<string>;
  onChanged: () => void;
}

function Body({ page, name, offered, onChanged }: BodyProps) {
  return (
    <>
      <VerdictPanel verdict={page.verdict} findings={page.findings} links={syncsVerdictLinks(page, name)} />
      <Strip page={page} />
      <SyncPanel kb={name} steps={page.sync_steps} onChanged={onChanged} />
      {page.newest_sync ? <SyncLanes page={page} /> : null}
      {page.findings.length ? (
        <Fixes
          findings={page.findings}
          passing={[]}
          empty=""
          pageFor={(action) => kbPageForAction(name, action)}
          labelFor={kbFixLabel}
          offered={offered}
        />
      ) : null}
      {page.history.length ? <History page={page} /> : null}
    </>
  );
}

/** The Syncs tab of knowledge base `name`'s page. */
export function SyncsTab({ service, name, args }: { service: Service; name: string; args: Record<string, string> }) {
  const days = askedDays(args, DAY_LIMITS);
  const [readings, setReadings] = useState(0);
  const query = new URLSearchParams({
    ...dayQuery(days),
    ...(readings ? { refresh: "true", n: String(readings) } : {}),
  });
  const read = useRead<KbSyncsPage>(`api/${BEDROCK_KB}/kbs/${encodeURIComponent(name)}/syncs?${query}`);
  const page = read.data;
  const actions = kbActions(name, service);
  return (
    <ActionsContext.Provider value={actions}>
      <div class={`${OV} aa-kby`}>
        <div class="aa-ov-controls tw:flex tw:items-center tw:gap-2">
          <DaysPicker
            id="kb-sync-days"
            days={days}
            limits={DAY_LIMITS}
            hrefFor={(window) => kbPage(name, SYNCS_TAB, window)}
            disabled={read.reading}
          />
          <span class="tw:ml-auto" />
          {page ? <span class={QUIET}>{`Read ${readAgo(page.read_at)}`}</span> : null}
          <button type="button" class={GHOST} disabled={read.reading} onClick={() => setReadings(readings + 1)}>
            <Icon of={RotateCw} />
            {read.reading ? "Reading…" : "Read again"}
          </button>
        </div>
        <PastDays days={days} now="The verdict, the last sync and what waits" />
        {read.error ? <Trouble>{`Couldn't read ${name}'s syncs: ${read.error}`}</Trouble> : null}
        {!page && read.reading ? <Waiting service={BEDROCK_KB}>Reading its syncs, and what waits…</Waiting> : null}
        {page ? <Body page={page} name={name} offered={actions.offered} onChanged={read.readAgain} /> : null}
      </div>
    </ActionsContext.Provider>
  );
}
