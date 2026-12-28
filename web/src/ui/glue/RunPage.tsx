/**
 * One run of a Glue job (`#/glue/@job_run/jr_...?job=orders-daily-etl`, GET /api/glue/run, server/glue_pages.py):
 * whether it worked and why not in one sentence, its length and cost against the job's usual run, what to do, what
 * changed since the last run that worked, its memory and CPU, and the last lines it wrote.
 */

import { RotateCw } from "lucide-preact";
import { useState } from "preact/hooks";
import type { RunPage as Page } from "../../api/glue";
import type { Service } from "../../api/types";
import { ActionsContext } from "../../blocks/actions";
import { readAgo } from "../../lib/ago";
import { momentWords } from "../../lib/ecs";
import { filePage } from "../../lib/filePage";
import { monthlyMoney } from "../../lib/functionList";
import {
  againstUsual,
  jobPage,
  runAddress,
  runLinks,
  runPage,
  shortRunId,
  timeoutWords,
  tookTime,
} from "../../lib/glue";
import type { Route } from "../../lib/route";
import { ServiceIcon } from "../bits";
import { Icon } from "../Icon";
import { B_NOTE, B_PRE, CRUMBS, GHOST, HEAD, OV, OV_ENTER, OV_PANEL, OV_PANEL_HEAD, PAGETITLE, QUIET } from "../look";
import { Trouble } from "../nim/Said";
import { KeepMePosted } from "../notifications/KeepMePosted";
import { Fixes, STRIP, Stat, VerdictPanel } from "../overview/Parts";
import { RegionTag } from "../RegionPicker";
import { Waiting } from "../scenes/Scene";
import { readAfresh, useRead } from "../useRead";
import { MetricsChart } from "./MetricsChart";
import { COLUMNS, FACTS, Fact } from "./parts";
import { RunList } from "./RunList";
import { RunLogPanel } from "./RunLogPanel";

const SIDE_FACTS = `${FACTS} tw:[&&]:grid-cols-[7em_minmax(0,1fr)] tw:[&&]:text-[.82rem]`;

function Strip({ page }: { page: Page }) {
  const { run } = page;
  return (
    <dl class={`${STRIP} ${OV_ENTER}`} style={{ "--aa-step": 1 }}>
      <Stat label={run.tone === "going" ? "Going for" : "Took"}>
        <dd>
          {tookTime(run.seconds)}
          <small>{againstUsual(run.seconds, page.typical)}</small>
        </dd>
      </Stat>
      <Stat label="Cost">
        <dd>
          {monthlyMoney(run.cost)}
          <small>{run.dpu_hours === null ? "" : `${run.dpu_hours.toFixed(2)} DPU-hours`}</small>
        </dd>
      </Stat>
      <Stat label="Workers">
        <dd>
          {run.size || "—"}
          <small>{run.is_flex ? "Flex" : ""}</small>
        </dd>
      </Stat>
      <Stat label="Would stop after">
        <dd>{page.timeout ? timeoutWords(page.timeout) : "no limit"}</dd>
      </Stat>
    </dl>
  );
}

/** Glue's own error, and the script with the line it names. */
function Said({ page }: { page: Page }) {
  if (!page.said) return null;
  const { script } = page.job;
  return (
    <section class={`${OV_PANEL} aa-gl-said ${OV_ENTER}`} style={{ "--aa-step": 2 }} aria-label="What Glue says">
      <div class={OV_PANEL_HEAD}>
        <h2>What Glue says</h2>
        {script.startsWith("s3://") ? (
          <a href={filePage(script)}>{page.line ? `Open the script, line ${page.line}` : "Open the script"}</a>
        ) : null}
      </div>
      <pre class={`${B_PRE} tw:whitespace-pre-wrap tw:wrap-anywhere`}>{page.said}</pre>
    </section>
  );
}

function SinceItWorked({ page }: { page: Page }) {
  const { before, changes } = page;
  if (!before) return null;
  return (
    <section class={OV_PANEL} aria-label="Last run that worked">
      <div class={OV_PANEL_HEAD}>
        <h2>Last run that worked</h2>
        <a href={runPage(page.job.name, before.id)}>Open it</a>
      </div>
      <dl class={SIDE_FACTS}>
        <Fact label="Started">{before.started ? momentWords(before.started) : "—"}</Fact>
        <Fact label="Took">{tookTime(before.seconds)}</Fact>
        <Fact label="Workers">{before.size}</Fact>
        <Fact label="Changed since">{changes.length ? changes.join("; ") : "nothing Glue keeps track of"}</Fact>
      </dl>
    </section>
  );
}

function RunFacts({ page }: { page: Page }) {
  const { run } = page;
  return (
    <section class={OV_PANEL} aria-label="The run">
      <div class={OV_PANEL_HEAD}>
        <h2>The run</h2>
      </div>
      <dl class={SIDE_FACTS}>
        <Fact label="Started">{run.started ? momentWords(run.started) : "not yet"}</Fact>
        <Fact label="Ended">{run.ended ? momentWords(run.ended) : "—"}</Fact>
        <Fact label="Started by">{run.trigger || (run.attempt ? "Glue, trying again" : "hand, or from outside")}</Fact>
        <Fact label="Version">{run.version ? `Glue ${run.version}` : "—"}</Fact>
        <Fact label="Arguments">{page.argument_names.join(", ") || "the job's own"}</Fact>
        <Fact label="ID">
          <code>{run.id}</code>
        </Fact>
      </dl>
    </section>
  );
}

function Body({ page }: { page: Page }) {
  const { name } = page.job;
  return (
    <>
      <VerdictPanel verdict={page.verdict} findings={page.findings} links={runLinks(page)} />
      <Strip page={page} />
      <Said page={page} />
      <div class={COLUMNS}>
        <div class="tw:flex tw:flex-col tw:gap-4.5 tw:min-w-0">
          {page.findings.length ? (
            <Fixes
              findings={page.findings}
              passing={[]}
              empty=""
              pageFor={() => null}
              labelFor={() => ""}
              offered={new Set()}
            />
          ) : null}
          <RunLogPanel key={page.run.id} job={name} run={page.run.id} />
          <MetricsChart page={page} />
        </div>
        <aside class="aa-gl-side tw:flex tw:flex-col tw:gap-4.5 tw:min-w-0">
          <SinceItWorked page={page} />
          <RunFacts page={page} />
        </aside>
      </div>
      {page.attempts.length > 1 ? (
        <section aria-label="Its tries">
          <h2 class="tw:mt-0 tw:mb-2 tw:text-[1rem] tw:font-semibold">Its tries</h2>
          <RunList job={name} runs={page.attempts} here={page.run.id} label="Its tries" />
        </section>
      ) : null}
    </>
  );
}

function Head({ service, job, run, page }: { service: Service; job: string; run: string; page: Page | null }) {
  return (
    <div class={`${HEAD} aa-pagehead`}>
      <p class={CRUMBS}>
        <a href="#/">Services</a>
        {" › "}
        <a href={`#/${service.key}`}>{service.title}</a>
        {" › "}
        <a href={jobPage(job)}>{job}</a>
      </p>
      <h1 class={PAGETITLE} title={run}>
        <ServiceIcon service={service} />
        {page?.run.started ? `Run of ${momentWords(page.run.started)}` : "Run"}
        <code class="tw:text-muted tw:text-[.8em]">{shortRunId(run)}</code>
        {page ? <RegionTag code={page.job.region} /> : null}
      </h1>
    </div>
  );
}

const NO_ACTIONS = { offered: new Set<string>(), run: () => {} };

/** The page of the run `route` names, of the job its address names. */
export function RunPage({ service, route }: { service: Service; route: Route }) {
  const job = route.args.job ?? "";
  const [readings, setReadings] = useState(0);
  const address = runAddress(job, route.name);
  const read = useRead<Page>(readings ? `${address}&n=${readings}` : address);
  const page = read.data;
  return (
    <ActionsContext.Provider value={NO_ACTIONS}>
      <Head service={service} job={job} run={route.name} page={page} />
      <div class={`${OV} aa-gl`}>
        <div class="aa-ov-controls tw:flex tw:items-center tw:gap-3">
          <span class="tw:ml-auto" />
          {page?.run.tone === "going" ? (
            <KeepMePosted
              thing={{ kind: "glue_run", parts: [job, page.run.id] }}
              isOpened
              onEnded={() => readAfresh("api/glue/")}
            />
          ) : null}
          {page ? <span class={QUIET}>{`Read ${readAgo(page.read_at)}`}</span> : null}
          <button type="button" class={GHOST} disabled={read.reading} onClick={() => setReadings(readings + 1)}>
            <Icon of={RotateCw} />
            {read.reading ? "Reading…" : "Read again"}
          </button>
        </div>
        {read.error ? <Trouble>{`Couldn't read the run: ${read.error}`}</Trouble> : null}
        {!page && read.reading ? (
          <Waiting service="glue">Reading the run, the ones before it and its metrics…</Waiting>
        ) : null}
        {page?.notes.map((note) => (
          <p key={note} class={`${B_NOTE} aa-b-warn`}>
            {note}
          </p>
        ))}
        {page ? <Body page={page} /> : null}
      </div>
    </ActionsContext.Provider>
  );
}
