/**
 * The region's knowledge bases on one map (#/bedrock_kb/connections, GET /api/bedrock_kb/connections): what feeds each
 * one, the database that holds its vectors and the model that makes them, anything shared drawn once, so it's plain
 * what a change would reach. The views keep lit what's broken, what no knowledge base uses and what several share.
 */

import { RotateCw } from "lucide-preact";
import { useState } from "preact/hooks";
import { type ConnectionNode, type RegionConnections as Page, REGION_CONNECTIONS } from "../../api/connections";
import { readAgo } from "../../lib/ago";
import { bedrockPage, CONNECTIONS_PAGE } from "../../lib/bedrock";
import { regionViews } from "../../lib/connections";
import { BedrockTabs } from "../bedrock/BedrockTabs";
import { Canvas, type CanvasTools, Lane } from "../connections/Canvas";
import { CARD, CardFace, MAP_AND_PANEL, ThingPanel } from "../connections/parts";
import { Icon } from "../Icon";
import { CHIP, GHOST, OV, QUIET, SR } from "../look";
import { Nothing, Trouble } from "../nim/Said";
import { Waiting } from "../scenes/Scene";
import { useRead } from "../useRead";

const COLUMNS = "repeat(4, minmax(0, 1fr))";
const LANES = [
  { lane: "files", title: "Your files" },
  { lane: "kb", title: "Knowledge bases" },
  { lane: "store", title: "Vector databases" },
  { lane: "model", title: "Vectors made by" },
];

function LaneCards({ nodes, tools }: { nodes: ConnectionNode[]; tools: CanvasTools }) {
  return (
    <>
      {nodes.map((node) => (
        <button key={node.key} type="button" class={`${CARD} ${tools.dimmed(node.key)}`} {...tools.bind(node.key)}>
          <CardFace node={node} />
        </button>
      ))}
    </>
  );
}

function Body({ page, asked }: { page: Page; asked: string }) {
  const [view, setView] = useState("");
  const [picked, setPicked] = useState(asked);
  const views = regionViews(page.nodes, page.wires);
  const node = page.nodes.find((each) => each.key === picked) ?? page.nodes.find((each) => each.lane === "kb");
  const pick = (key: string) => {
    setPicked(key);
    history.replaceState(null, "", bedrockPage(CONNECTIONS_PAGE, { pick: key }));
  };
  if (!node) return <Nothing>There's no knowledge base in this region yet.</Nothing>;
  return (
    <>
      <fieldset class="tw:[&_button]:[font-family:inherit] tw:flex tw:flex-wrap tw:gap-1.5 tw:m-0 tw:p-0 tw:border-0">
        <legend class={SR}>Keep lit</legend>
        {[{ key: "", label: "Everything" }, ...views].map((each) => (
          <button
            key={each.key}
            type="button"
            class={`${CHIP}${each.key === view ? " aa-on" : ""}`}
            aria-pressed={each.key === view}
            onClick={() => setView(each.key)}
          >
            {each.label}
          </button>
        ))}
      </fieldset>
      <div class={MAP_AND_PANEL}>
        <Canvas
          label="The region's knowledge bases and what they share"
          wires={page.wires}
          columns={COLUMNS}
          picked={node.key}
          onPick={pick}
          lit={views.find((each) => each.key === view)?.keys ?? null}
          drawn={page.read_at}
        >
          {(tools) =>
            LANES.map(({ lane, title }) => (
              <Lane key={lane} title={title}>
                <LaneCards nodes={page.nodes.filter((each) => each.lane === lane)} tools={tools} />
              </Lane>
            ))
          }
        </Canvas>
        <ThingPanel node={node} kb="" />
      </div>
      {page.notes.map((note) => (
        <p key={note} class={`${QUIET} tw:m-0`}>
          {note}
        </p>
      ))}
    </>
  );
}

/** The region's connections, once read. */
export function RegionConnections({ args }: { args: Record<string, string> }) {
  const [readings, setReadings] = useState(0);
  const read = useRead<Page>(readings ? `${REGION_CONNECTIONS}?refresh=true&n=${readings}` : REGION_CONNECTIONS);
  const page = read.data;
  return (
    <>
      <BedrockTabs on={CONNECTIONS_PAGE}>
        {page ? <span class={QUIET}>{`${page.region} · read ${readAgo(page.read_at)}`}</span> : null}
        <button type="button" class={GHOST} disabled={read.reading} onClick={() => setReadings(readings + 1)}>
          <Icon of={RotateCw} />
          {read.reading ? "Reading…" : "Read again"}
        </button>
      </BedrockTabs>
      <div class={`${OV} aa-cx tw:mt-5`}>
        <div>
          <h1 class="tw:m-0 tw:text-[1.3rem] tw:font-semibold">{page?.headline ?? "What the knowledge bases share"}</h1>
          <p class="tw:mt-0.5 tw:mb-0 tw:text-muted tw:text-[.92rem]">
            Point at anything to see what depends on it before you change or delete it.
          </p>
        </div>
        {read.error ? <Trouble>{`Couldn't read the connections: ${read.error}`}</Trouble> : null}
        {!page && read.reading ? (
          <Waiting service="bedrock_kb">Reading every knowledge base's settings and the region's agents…</Waiting>
        ) : null}
        {page ? <Body key={page.read_at} page={page} asked={args.pick ?? ""} /> : null}
      </div>
    </>
  );
}
