/**
 * A bucket's Connected to tab, drawn from GET /api/s3/buckets/<bucket>/connections: what its policy lets write to it,
 * the functions, queues, topics and rules its events go to, and the buckets its copies and logs go to, on the map a
 * knowledge base's connections are drawn on. The one picked is explained beside it, with what opens it; under the map,
 * what's broken and the command that mends it. Nothing here changes the bucket.
 */

import { RotateCw } from "lucide-preact";
import { useState } from "preact/hooks";
import type { BucketConnections, ConnectionNode } from "../../api/connections";
import { bucketConnectionsAddress } from "../../api/connections";
import { readAgo } from "../../lib/ago";
import { bucketPage, CONNECTED_TAB } from "../../lib/bucketPages";
import { Canvas, type CanvasTools, Lane } from "../connections/Canvas";
import { CARD, CardFace, MAP_AND_PANEL, ThingPanel } from "../connections/parts";
import { Icon } from "../Icon";
import { GHOST, OV, QUIET } from "../look";
import { Trouble } from "../nim/Said";
import { Fixes } from "../overview/Parts";
import { Waiting } from "../scenes/Scene";
import { useRead } from "../useRead";

export interface ConnectedProps {
  bucket: string;
  /** The thing the address has picked, '' for the first worth a look. */
  pick: string;
}

const LANES = [
  { title: "Writes here", lanes: ["in"] },
  { title: "The bucket", lanes: ["here"] },
  { title: "Where it goes", lanes: ["out", "readers"] },
  { title: "Then on to", lanes: ["rules"] },
];
const NOTHING_RUNS_HERE = { pageFor: () => null, labelFor: () => "", offered: new Set<string>() };

function LaneCards({ nodes, tools }: { nodes: ConnectionNode[]; tools: CanvasTools }) {
  return nodes.map((node) => (
    <button key={node.key} type="button" class={`${CARD} ${tools.dimmed(node.key)}`} {...tools.bind(node.key)}>
      <CardFace node={node} />
    </button>
  ));
}

function BucketMap({
  page,
  picked,
  onPick,
}: {
  page: BucketConnections;
  picked: string;
  onPick: (key: string) => void;
}) {
  const lanes = LANES.map((lane) => ({ ...lane, nodes: page.nodes.filter((node) => lane.lanes.includes(node.lane)) }));
  const shown = lanes.filter((lane) => lane.nodes.length);
  return (
    <Canvas
      label={`What ${page.bucket} is connected to`}
      wires={page.wires}
      columns={`repeat(${shown.length}, minmax(0, 1fr))`}
      picked={picked}
      onPick={onPick}
      drawn={page.read_at}
    >
      {(tools) =>
        shown.map((lane) => (
          <Lane key={lane.title} title={lane.title}>
            <LaneCards nodes={lane.nodes} tools={tools} />
          </Lane>
        ))
      }
    </Canvas>
  );
}

function firstPick(nodes: ConnectionNode[], asked: string): string {
  const found =
    nodes.find((node) => node.key === asked) ??
    nodes.find((node) => node.tone === "bad") ??
    nodes.find((node) => node.lane === "out") ??
    nodes[0];
  return found?.key ?? "";
}

function Body({ page, pick }: { page: BucketConnections; pick: string }) {
  const [picked, setPicked] = useState(firstPick(page.nodes, pick));
  const node = page.nodes.find((each) => each.key === picked);
  const choose = (key: string) => {
    setPicked(key);
    history.replaceState(null, "", bucketPage(page.bucket, CONNECTED_TAB, { pick: key }));
  };
  return (
    <>
      <div class={MAP_AND_PANEL}>
        <BucketMap page={page} picked={picked} onPick={choose} />
        {node ? <ThingPanel node={node} kb="" /> : null}
      </div>
      {page.findings.length ? <Fixes findings={page.findings} passing={[]} empty="" {...NOTHING_RUNS_HERE} /> : null}
      {page.notes.map((note) => (
        <p key={note} class={`${QUIET} tw:m-0`}>
          {note}
        </p>
      ))}
    </>
  );
}

export function ConnectedTab({ bucket, pick }: ConnectedProps) {
  const [readings, setReadings] = useState(0);
  const base = bucketConnectionsAddress(bucket);
  const read = useRead<BucketConnections>(readings ? `${base}?n=${readings}` : base);
  const page = read.data;
  return (
    <div class={`${OV} aa-cx`}>
      <div class="tw:flex tw:items-start tw:gap-3">
        <div class="tw:min-w-0">
          <h2 class="tw:m-0 tw:text-[1.2rem] tw:font-semibold">{page?.headline ?? "What it's connected to"}</h2>
          <p class="tw:mt-0.5 tw:mb-0 tw:text-muted tw:text-[.92rem]">
            Point at anything to light up its path; click it to see what it is and open it.
          </p>
        </div>
        <span class="tw:ml-auto" />
        {page ? <span class={`${QUIET} tw:whitespace-nowrap tw:mt-1.5`}>{`Read ${readAgo(page.read_at)}`}</span> : null}
        <button type="button" class={GHOST} disabled={read.reading} onClick={() => setReadings(readings + 1)}>
          <Icon of={RotateCw} />
          {read.reading ? "Reading…" : "Read again"}
        </button>
      </div>
      {read.error ? <Trouble>{`Couldn't read what ${bucket} is connected to: ${read.error}`}</Trouble> : null}
      {!page && read.reading ? <Waiting service="s3">Reading its settings and where its events go…</Waiting> : null}
      {page ? <Body key={page.read_at} page={page} pick={pick} /> : null}
    </div>
  );
}
