/**
 * SageMaker's Running now tab: everything billing by the hour as bars, the dearest first and what looks forgotten in
 * amber, beside the one picked (why it's fine or forgotten, the command that stops it and what stays after, and a
 * notebook's settings), then the stopped notebooks whose disks are still billed. Nothing here stops anything.
 */

import type { ComponentChildren } from "preact";
import type { BilledThing, NotebookSettings, RunningPage, StoppedDisk } from "../../api/sagemaker";
import { CopyButton } from "../../blocks/actions";
import { changedAgo } from "../../lib/ago";
import { asksOf } from "../../lib/nimAnswers";
import {
  dollars,
  ENDPOINTS_TAB,
  isNotRunning,
  MACHINE_TAB,
  pickedThing,
  RUNNING_TAB,
  sagemakerAddress,
  sagemakerPage,
  trainingJobPage,
  wholeDollars,
} from "../../lib/sagemakerPage";
import { spanWords } from "../../lib/thisMachine";
import { Command } from "../apigateway/TabParts";
import { Pill } from "../athena/parts";
import { B_NOTE, QUIET } from "../look";
import { Counted, GROUP, GROW_RIGHT, VerdictPanel, whole } from "../overview/Parts";
import { useRead } from "../useRead";
import { Boxed, Facts, Figure, NAME, Notes, NUMBER, Panel, ROW, SMALL, Strip, TABLE, TWO } from "./parts";

const PERCENT = 100;
const THINNEST_BAR = 0.8;
const MS = 1000;
const COLUMNS = "tw:grid-cols-[205px_minmax(60px,1fr)_70px_172px]";

function pick(thing: BilledThing) {
  location.replace(sagemakerPage(RUNNING_TAB, { pick: thing.lookup || thing.name }));
}

function BilledRow({ thing, dearest, isOn }: { thing: BilledThing; dearest: number; isOn: boolean }) {
  const share = dearest ? ((thing.hourly ?? 0) / dearest) * PERCENT : 0;
  return (
    <button
      type="button"
      class={`${ROW} ${COLUMNS}${isOn ? " aa-on" : ""}`}
      aria-pressed={isOn}
      onClick={() => pick(thing)}
    >
      <span class="tw:min-w-0">
        <b class={NAME}>{thing.title}</b>
        <small class={SMALL}>{thing.is_this ? `${thing.what} · this notebook` : thing.what}</small>
      </span>
      <span class="tw:h-2.5 tw:rounded tw:bg-paper-2 tw:overflow-hidden" aria-hidden="true">
        <i
          class={`tw:block tw:h-full tw:rounded ${thing.is_forgotten ? "tw:bg-warn" : "tw:bg-accent"} ${GROW_RIGHT}`}
          style={{ width: `${Math.max(share, THINNEST_BAR)}%` }}
        />
      </span>
      <span class={NUMBER}>{thing.hourly ? dollars(thing.hourly) : "—"}</span>
      <small class={`tw:text-[.8rem] ${thing.is_forgotten ? "tw:text-warn tw:font-semibold" : "tw:text-muted"}`}>
        {thing.stops}
      </small>
    </button>
  );
}

function Settings({ lookup }: { lookup: string }) {
  const read = useRead<NotebookSettings>(sagemakerAddress("notebook", { name: lookup }));
  if (read.error) return <p class={QUIET}>{`Its settings couldn't be read: ${read.error}`}</p>;
  if (!read.data) return <p class={QUIET}>Reading its settings…</p>;
  return (
    <>
      <Notes notes={read.data.notes} />
      <Facts rows={read.data.settings} />
    </>
  );
}

function monthWords(thing: BilledThing): string {
  if (thing.monthly === null) return thing.hourly === null ? "price not known" : "it ends by itself";
  return thing.monthly ? `${wholeDollars(thing.monthly)} if left on` : "nothing while nobody calls it";
}

/** Where more about it is: a job's page, the endpoints' traffic, this machine live; '' for the rest. */
function placeOf(thing: BilledThing): ComponentChildren {
  if (thing.kind === "training job") return <a href={trainingJobPage(thing.name)}>Open its log and settings</a>;
  if (thing.kind === "endpoint") return <a href={sagemakerPage(ENDPOINTS_TAB)}>See its requests a day</a>;
  return thing.is_this ? <a href={sagemakerPage(MACHINE_TAB)}>Watch it live</a> : "";
}

function Detail({ thing }: { thing: BilledThing }) {
  const runningFor = thing.since ? spanWords((Date.now() - Date.parse(thing.since)) / MS) : "";
  return (
    <Panel
      title={<span class={NAME}>{thing.title}</span>}
      note={thing.is_forgotten ? <Pill label="Looks forgotten" tone="warn" /> : <Pill label="Fine" tone="ok" />}
      step={3}
    >
      <Boxed tone={thing.is_forgotten ? "warn" : ""}>
        <p>{thing.note}</p>
        {thing.stop ? (
          <>
            <p class="tw:font-semibold">{thing.kind === "endpoint" ? "To delete it" : "To stop it"}</p>
            <Command text={thing.stop} />
          </>
        ) : null}
        {thing.after ? <p class={QUIET}>{thing.after}</p> : null}
      </Boxed>
      <Facts
        rows={[
          ["What", thing.what],
          ["Runs on", thing.instances],
          ["Running for", runningFor],
          ["An hour", thing.hourly === null ? "price not known" : dollars(thing.hourly)],
          ["A month", monthWords(thing)],
          ["More", placeOf(thing)],
        ]}
      />
      {thing.lookup ? (
        <>
          <h3 class={`${GROUP} tw:mt-4!`}>Its settings</h3>
          <Settings key={thing.lookup} lookup={thing.lookup} />
        </>
      ) : null}
    </Panel>
  );
}

function StoppedRow({ disk }: { disk: StoppedDisk }) {
  return (
    <tr>
      <td class={NAME}>{disk.name}</td>
      <td>{changedAgo(disk.since) || "—"}</td>
      <td class={NUMBER}>{disk.volume_gb === null ? "—" : `${whole(disk.volume_gb)} GB`}</td>
      <td class={NUMBER}>{dollars(disk.monthly)}</td>
      <td class="tw:text-right">
        <CopyButton text={disk.delete} label="Copy delete command" />
      </td>
    </tr>
  );
}

function Stopped({ disks }: { disks: StoppedDisk[] }) {
  if (!disks.length) return null;
  return (
    <Panel
      title="Stopped, and their disks still billed"
      note="deleting a notebook instance deletes its disk: copy what you need to S3 first"
      step={4}
    >
      <table class={TABLE}>
        <thead>
          <tr>
            <th>Notebook instance</th>
            <th>Stopped</th>
            <th class="tw:text-right!">Disk</th>
            <th class="tw:text-right!">A month</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {disks.map((disk) => (
            <StoppedRow key={disk.name} disk={disk} />
          ))}
        </tbody>
      </table>
    </Panel>
  );
}

function Numbers({ page }: { page: RunningPage }) {
  const { totals } = page;
  if (!totals) return null;
  const forgotten = totals.forgotten ? `${totals.forgotten} of the ${totals.running}` : "nothing";
  return (
    <Strip>
      <Figure label="Running now" about={totals.kinds}>
        <Counted value={totals.running} format={whole} />
      </Figure>
      <Figure
        label="Costs"
        unit="an hour"
        about={totals.unpriced ? `${totals.unpriced} without a known price` : "at list prices"}
      >
        <Counted value={totals.hourly} format={dollars} />
      </Figure>
      <Figure label="If all left on" unit="a month" about="an estimate">
        <Counted value={totals.monthly} format={wholeDollars} />
      </Figure>
      <Figure label="Looks forgotten" tone={totals.forgotten ? "warn" : ""} unit="a month" about={forgotten}>
        <Counted value={totals.forgotten_monthly} format={wholeDollars} />
      </Figure>
      <Figure
        label="Stopped, still billed"
        unit="a month"
        about={`${totals.stopped} ${totals.stopped === 1 ? "notebook's disk" : "notebooks' disks"}`}
      >
        <Counted value={totals.stopped_monthly} format={wholeDollars} />
      </Figure>
    </Strip>
  );
}

export function Running({ page, args }: { page: RunningPage; args: Record<string, string> }) {
  const shown = pickedThing(page.running, args.pick);
  const forgotten = page.running.find((thing) => thing.is_forgotten);
  const dearest = Math.max(0, ...page.running.map((thing) => thing.hourly ?? 0));
  const links = forgotten
    ? [
        {
          label: "See the first one",
          href: sagemakerPage(RUNNING_TAB, { pick: forgotten.lookup || forgotten.name }),
          isPrimary: true,
        },
      ]
    : [];
  return (
    <>
      <VerdictPanel verdict={page.verdict} asks={asksOf(page.answers)} links={links} />
      <Numbers page={page} />
      <Notes notes={page.notes} />
      {isNotRunning(page.running, args.pick) ? (
        <p class={`${B_NOTE} aa-b-info`}>{`${args.pick} isn't running now.`}</p>
      ) : null}
      {shown ? (
        <div class={TWO}>
          <Panel title="What's billing by the hour" note="the longest bar costs most · amber looks forgotten">
            {page.running.map((thing) => (
              <BilledRow key={thing.key} thing={thing} dearest={dearest} isOn={thing.key === shown.key} />
            ))}
          </Panel>
          <Detail thing={shown} />
        </div>
      ) : null}
      <Stopped disks={page.stopped} />
    </>
  );
}
