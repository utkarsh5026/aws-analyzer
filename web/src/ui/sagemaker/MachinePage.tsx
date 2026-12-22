/**
 * SageMaker's "This machine" page (`#/sagemaker_env/machine`): the notebook or Studio app this page's server runs on,
 * watched live. It reads like the Lambda function page's Overview: the verdict in one sentence with what to do next,
 * one strip of numbers (CPU, memory, GPU, disk, kernels, what it has cost so far) moving with each reading, the last
 * ten minutes as a chart, what's running (each kernel by its notebook, busy or idle and for how long), what to fix,
 * numbered, beside what fills the disk, what it costs and the Python it runs. The server reads the machine every few
 * seconds whoever is looking (server/machine_watch.py), so the chart is full when the page opens; Pause stops
 * following it. Nothing here stops or deletes anything: the commands are there to copy.
 */

import { Pause, Play, RotateCw } from "lucide-preact";
import { useEffect, useState } from "preact/hooks";
import type { MachineNow, MachinePage as Page } from "../../api/sagemaker";
import type { Service } from "../../api/types";
import { ActionsContext } from "../../blocks/actions";
import type { Action } from "../../blocks/types";
import { formTextsOf } from "../../lib/kbPages";
import { humanSize } from "../../lib/progress";
import { routeFor } from "../../lib/route";
import { costNow, hostVerdictLinks, SAGEMAKER, uptimeWords } from "../../lib/thisMachine";
import { ServiceIcon } from "../bits";
import { Icon } from "../Icon";
import { Sparkline } from "../lambda/OverviewCharts";
import { B_NOTE, CRUMBS, GHOST, HEAD, OV, OV_ENTER, OV_PANEL, OV_PANEL_HEAD, PAGETITLE, QUIET } from "../look";
import { Trouble } from "../nim/Said";
import { Counted, Fixes, METER, METER_FILL, STRIP, Stat, VerdictPanel, whole } from "../overview/Parts";
import { Waiting } from "../scenes/Scene";
import { MachineChart } from "./MachineChart";
import { CostPanel, DiskPanel, PythonPanel } from "./MachineSide";
import { Processes } from "./Processes";
import { type LiveMachine, useMachine } from "./useMachine";

const PERCENT = 100;
const SECOND = 1000;
const TICK_MS = 1000;
const SPARK_POINTS = 40;
const GB = 1024 ** 3;

const SUB =
  "aa-mx-sub tw:mt-px tw:text-[.74rem] tw:text-muted tw:whitespace-nowrap tw:overflow-hidden tw:text-ellipsis";
const PILL = [
  "aa-mx-live tw:inline-flex tw:items-center tw:gap-2 tw:py-1 tw:px-3 tw:border tw:border-line-2 tw:rounded-full",
  "tw:bg-surface tw:text-ink tw:text-[.8rem] tw:font-medium tw:whitespace-nowrap",
].join(" ");
const LIVE_DOT = [
  "aa-mx-dot tw:relative tw:w-2 tw:h-2 tw:rounded-full tw:bg-ok tw:after:absolute tw:after:inset-0",
  "tw:after:rounded-full tw:after:bg-ok tw:after:motion-safe:[animation:aa-ping_1.6s_ease-out_infinite]",
  "tw:[.aa-paused_&]:bg-muted tw:[.aa-paused_&]:after:hidden",
].join(" ");
const COLUMNS = [
  "aa-mx-columns tw:grid tw:grid-cols-[minmax(0,1.75fr)_minmax(300px,1fr)] tw:gap-4.5 tw:items-start tw:mt-1",
].join(" ");
const COLUMN = "tw:flex tw:flex-col tw:gap-4.5 tw:min-w-0";

function useNow(): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(timer);
  }, []);
  return now;
}

function percent(share: number | null): number {
  return share === null ? 0 : share * PERCENT;
}

function sparkOf(live: LiveMachine, value: (point: LiveMachine["history"][number]) => number | null): number[] {
  return live.history
    .slice(-SPARK_POINTS)
    .map(value)
    .filter((each): each is number => each !== null);
}

function Meter({ share }: { share: number }) {
  return (
    <div class={METER} aria-hidden="true">
      <i class={METER_FILL} style={{ width: `${Math.max(1, Math.min(share, 1) * PERCENT)}%` }} />
    </div>
  );
}

function CpuStat({ machine, live }: { machine: MachineNow; live: LiveMachine }) {
  const load = machine.load[0];
  return (
    <Stat label="CPU">
      <dd>
        <Counted value={percent(machine.cpu)} format={whole} />
        <small>%</small>
      </dd>
      <p class={SUB}>{load === undefined ? "" : `load ${load.toFixed(2)} of ${machine.cpus} vCPUs`}</p>
      <Sparkline values={sparkOf(live, (point) => point.cpu)} />
    </Stat>
  );
}

function MemoryStat({ machine, live }: { machine: MachineNow; live: LiveMachine }) {
  const used = machine.memory_used ?? 0;
  const total = machine.memory_total ?? 0;
  const swapping = machine.swap_used ? ` · ${humanSize(machine.swap_used)} swapped` : "";
  return (
    <Stat label="Memory">
      <dd>
        <Counted value={used / GB} format={(value) => value.toFixed(1)} />
        <small>GB</small>
      </dd>
      <p class={SUB}>{total ? `of ${humanSize(total)} · ${Math.round((used / total) * PERCENT)}%${swapping}` : ""}</p>
      <Sparkline values={sparkOf(live, (point) => point.memory)} />
    </Stat>
  );
}

function GpuStat({ machine, isProblem }: { machine: MachineNow; isProblem: boolean }) {
  const gpu = machine.gpus[0];
  if (!gpu) {
    return (
      <Stat label="GPU">
        <dd>—</dd>
        <p class={SUB}>none on this machine</p>
      </Stat>
    );
  }
  const memory = gpu.memory_total ? `${humanSize(gpu.memory_used ?? 0)} of ${humanSize(gpu.memory_total)}` : "";
  return (
    <Stat label={machine.gpus.length > 1 ? `GPUs (${machine.gpus.length})` : "GPU"} tone={isProblem ? "warn" : ""}>
      <dd>
        <Counted value={percent(gpu.busy)} format={whole} />
        <small>% busy</small>
      </dd>
      <p class={SUB}>{memory ? `${memory} used` : gpu.name}</p>
      <Meter share={gpu.busy ?? 0} />
    </Stat>
  );
}

function DiskStat({ machine, isProblem }: { machine: MachineNow; isProblem: boolean }) {
  const disk = machine.disks[0];
  if (!disk?.total) {
    return (
      <Stat label="Disk">
        <dd>—</dd>
        <p class={SUB}>not measured</p>
      </Stat>
    );
  }
  const share = disk.used / disk.total;
  return (
    <Stat label="Disk" tone={isProblem ? "warn" : ""}>
      <dd>
        <Counted value={share * PERCENT} format={whole} />
        <small>% full</small>
      </dd>
      <p class={SUB}>{`${humanSize(disk.free)} free of ${humanSize(disk.total)}`}</p>
      <Meter share={share} />
    </Stat>
  );
}

function KernelStat({ machine }: { machine: MachineNow }) {
  const total = machine.memory_total ?? 0;
  return (
    <Stat label="Kernels">
      <dd>
        <Counted value={machine.kernels} format={whole} />
        <small>running</small>
      </dd>
      <p class={SUB}>{`${machine.kernels_busy} busy · hold ${humanSize(machine.kernels_memory)}`}</p>
      {total ? <Meter share={machine.kernels_memory / total} /> : null}
    </Stat>
  );
}

function sinceWords(seconds: number | null, now: number): string {
  if (seconds === null) return "";
  const started = new Date(now - seconds * SECOND);
  return `since ${started.toLocaleDateString("en-US", { weekday: "short" })}`;
}

function CostStat({ page, spent, now }: { page: Page; spent: number | null; now: number }) {
  const { hourly, running_seconds: seconds } = page.cost;
  return (
    <Stat label="Cost so far">
      <dd>{spent === null ? "—" : <Counted value={spent} format={(value) => `$${value.toFixed(2)}`} />}</dd>
      <p class={SUB}>
        {hourly === null ? "price not known" : `$${hourly.toFixed(2)}/hour · ${sinceWords(seconds, now)}`}
      </p>
    </Stat>
  );
}

function Strip({ page, live, now }: { page: Page; live: LiveMachine; now: number }) {
  const machine = live.now ?? page.now;
  const parts = new Set(page.verdict.parts);
  const spent = costNow(page.cost, page.read_at, now);
  return (
    <dl class={`${STRIP} tw:grid-cols-6! ${OV_ENTER}`} style={{ "--aa-step": 1 }}>
      <CpuStat machine={machine} live={live} />
      <MemoryStat machine={machine} live={live} />
      <GpuStat machine={machine} isProblem={parts.has("gpu")} />
      <DiskStat machine={machine} isProblem={parts.has("disk")} />
      <KernelStat machine={machine} />
      <CostStat page={page} spent={spent} now={now} />
    </dl>
  );
}

function chartWords(live: LiveMachine): string {
  const latest = live.history[live.history.length - 1];
  if (!latest) return "no readings yet";
  const cpu = latest.cpu === null ? "" : `CPU ${Math.round(latest.cpu * PERCENT)}%`;
  const memory = latest.memory === null ? "" : `memory ${Math.round(latest.memory * PERCENT)}%`;
  const gpu = latest.gpu === null ? "" : latest.gpu ? `GPU ${Math.round(latest.gpu * PERCENT)}%` : "GPU unused";
  return [cpu, memory, gpu].filter(Boolean).join(", ");
}

function Notes({ page }: { page: Page }) {
  const unread = Object.entries(page.errors).map(([part, why]) => `Its ${part} couldn't be read: ${why}`);
  return (
    <>
      {unread.map((note) => (
        <p key={note} class={`${B_NOTE} aa-b-warn`}>
          {note}
        </p>
      ))}
    </>
  );
}

function Body({ page, live, now, offered }: { page: Page; live: LiveMachine; now: number; offered: Set<string> }) {
  const machine = live.now ?? page.now;
  const storage = page.disk ? humanSize(page.disk.total) : "";
  return (
    <>
      <VerdictPanel verdict={page.verdict} links={hostVerdictLinks(page.verdict.parts, page.disk)} />
      <Strip page={page} live={live} now={now} />
      <Notes page={page} />
      <div class={COLUMNS}>
        <div class={COLUMN}>
          <section class={`${OV_PANEL} ${OV_ENTER}`} style={{ "--aa-step": 3 }} aria-label="The last 10 minutes">
            <div class={`${OV_PANEL_HEAD} tw:mb-3!`}>
              <h2>The last 10 minutes</h2>
              <span>{chartWords(live)}</span>
            </div>
            <MachineChart points={live.history} seconds={page.history_seconds} />
          </section>
          <section id="aa-mx-running" class={`${OV_PANEL} ${OV_ENTER} tw:scroll-mt-4`} style={{ "--aa-step": 4 }}>
            <Processes machine={machine} now={now} />
          </section>
          <section id="aa-mx-fixes" class="tw:scroll-mt-4">
            <Fixes
              findings={page.findings}
              passing={page.passing}
              empty="Nothing to fix: this machine has room to work."
              pageFor={() => null}
              labelFor={() => ""}
              offered={offered}
            />
          </section>
        </div>
        <div class={`${COLUMN} tw:sticky tw:top-4`}>
          <DiskPanel disk={page.disk} />
          <CostPanel
            cost={page.cost}
            spent={costNow(page.cost, page.read_at, now)}
            region={page.where.region}
            storage={storage}
          />
          <PythonPanel python={page.python} />
        </div>
      </div>
    </>
  );
}

function agoWords(readAt: string, now: number): string {
  const seconds = Math.max(0, Math.round((now - Date.parse(readAt)) / SECOND));
  return seconds < 2 ? "updated just now" : `updated ${seconds} s ago`;
}

function LiveControls({ live, now }: { live: LiveMachine; now: number }) {
  const watchSeconds = live.page?.watch_seconds ?? 0;
  const isOff = live.isPaused || Boolean(live.ended);
  return (
    <div
      class={`aa-mx-controls tw:flex tw:items-center tw:gap-2.5 tw:text-[.8rem] tw:text-muted ${isOff ? "aa-paused" : ""}`}
    >
      {live.readAt ? <span class="tw:whitespace-nowrap">{agoWords(live.readAt, now)}</span> : null}
      <span class={PILL}>
        <span class={LIVE_DOT} aria-hidden="true" />
        {isOff ? "Paused" : `Live · every ${watchSeconds} s`}
      </span>
      <button type="button" class={GHOST} onClick={() => live.setPaused(!isOff)}>
        <Icon of={isOff ? Play : Pause} />
        {isOff ? "Resume" : "Pause"}
      </button>
      <button
        type="button"
        class={GHOST}
        disabled={live.reading}
        onClick={live.readAgain}
        title="Read the disk, the notebook's settings and the cost again"
      >
        <Icon of={RotateCw} />
        {live.reading ? "Reading…" : "Read again"}
      </button>
    </div>
  );
}

function Head({ service, live, now }: { service: Service; live: LiveMachine; now: number }) {
  const where = live.page?.where;
  const booted = live.now?.booted ?? null;
  return (
    <div class={`${HEAD} aa-pagehead tw:flex tw:flex-wrap tw:items-end tw:justify-between tw:gap-4`}>
      <div class="tw:min-w-0">
        <p class={CRUMBS}>
          <a href="#/">Services</a>
          {" › "}
          <a href={`#/${service.key}`}>{service.title}</a>
          {" › this machine"}
        </p>
        <h1 class={PAGETITLE}>
          <ServiceIcon service={service} />
          This machine
        </h1>
        {where ? (
          <p class="aa-mx-where tw:m-0 tw:flex tw:flex-wrap tw:gap-x-3.5 tw:gap-y-1 tw:text-muted tw:text-[.84rem]">
            <span class="tw:text-ink">{where.label}</span>
            {where.instance_type ? (
              <span>
                <code class="tw:font-mono tw:text-[.8rem] tw:text-ink">{where.instance_type}</code>
                {where.size ? ` · ${where.size}` : ""}
              </span>
            ) : null}
            {booted ? <span>{`up ${uptimeWords(booted, now)}`}</span> : null}
          </p>
        ) : null}
      </div>
      <LiveControls live={live} now={now} />
    </div>
  );
}

function useFocus(place: string | undefined, isReady: boolean) {
  useEffect(() => {
    if (!place || !isReady) return;
    const target = document.getElementById(`aa-mx-${place}`);
    const isCalm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    target?.scrollIntoView({ behavior: isCalm ? "auto" : "smooth", block: "start" });
  }, [place, isReady]);
}

function useActions(service: Service) {
  const offered = new Set(service.commands.map((command) => command.name));
  const run = (action: Action) => {
    const command = service.commands.find((each) => each.name === action.command);
    const texts = command ? formTextsOf(command, action) : null;
    if (command && texts) location.hash = routeFor(SAGEMAKER, command.name, { ...texts, run: "1" });
  };
  return { offered, run };
}

/** The machine page; `args.focus` scrolls to a part of it ('disk', 'fixes', 'running'), as the verdict's buttons do. */
export function MachinePage({ service, args }: { service: Service; args: Record<string, string> }) {
  const live = useMachine();
  const now = useNow();
  const actions = useActions(service);
  useFocus(args.focus, Boolean(live.page));
  const page = live.page;
  return (
    <ActionsContext.Provider value={actions}>
      <Head service={service} live={live} now={now} />
      <div class={`${OV} aa-mx`}>
        {live.error ? <Trouble>{`Couldn't read this machine: ${live.error}`}</Trouble> : null}
        {live.ended ? <p class={QUIET}>{`${live.ended} Resume to follow it again.`}</p> : null}
        {!page && live.reading ? (
          <Waiting service="sagemaker_env">
            Reading this machine, its disk, the notebook's settings and what it costs…
          </Waiting>
        ) : null}
        {page ? <Body page={page} live={live} now={now} offered={actions.offered} /> : null}
      </div>
    </ActionsContext.Provider>
  );
}
