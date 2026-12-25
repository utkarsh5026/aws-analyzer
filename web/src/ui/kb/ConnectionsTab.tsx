/**
 * The Connections tab of a knowledge base's page (GET .../kbs/<kb>/connections, server/kb_connections.py): everything
 * it's connected to on one map, left to right as a file becomes an answer. Its data sources, how each is read and cut,
 * the embedding model, the vector database with its index and the fields inside it, and who asks it. A click says what
 * a thing is, what stops without it, and opens it. The slower checks (what's really in the index, what the role may
 * do) come after the map and are put on it.
 */

import { Check, CircleHelp, KeyRound, RotateCw, X } from "lucide-preact";
import { useState } from "preact/hooks";
import {
  type ConnectionChecks,
  type ConnectionNode,
  type Connections,
  connectionsAddress,
  type RoleCheck,
} from "../../api/connections";
import { readAgo } from "../../lib/ago";
import { INDEX_KEY, ROLE_KEY, roleWords, withNews } from "../../lib/connections";
import { rolePage } from "../../lib/iam";
import { CONNECTIONS_TAB, kbPage } from "../../lib/kbPages";
import { Canvas, type CanvasTools, Lane } from "../connections/Canvas";
import { CARD, CARD_FLAT, CardFace, MAP_AND_PANEL, ThingPanel } from "../connections/parts";
import { Icon } from "../Icon";
import { B_NOTE, GHOST, OV, QUIET } from "../look";
import { Trouble } from "../nim/Said";
import { Waiting } from "../scenes/Scene";
import { useRead } from "../useRead";

const COLUMNS = "minmax(0,1fr) minmax(0,1.12fr) minmax(0,1.42fr) minmax(0,1fr)";
const CUTS_KEY = "cuts";
const STORE_KEY = "store";
const STORE_BOX = [
  "aa-cx-store tw:border tw:border-accent tw:rounded-xl tw:overflow-hidden",
  "tw:bg-[color-mix(in_srgb,var(--accent)_7%,var(--surface))] tw:motion-safe:[transition:opacity_.18s]",
].join(" ");
const INDEX_BOX =
  "tw:mx-2.5 tw:mb-2.5 tw:max-[1380px]:mx-1.5 tw:max-[1380px]:mb-1.5 tw:border tw:border-line-2 tw:rounded-[9px] tw:bg-surface tw:overflow-hidden";
const FIELD = [
  "aa-cx-field tw:block tw:w-full tw:text-left tw:border-0 tw:border-t tw:border-line tw:bg-transparent tw:py-2",
  "tw:px-3 tw:text-ink tw:font-sans tw:text-[.82rem] tw:cursor-pointer tw:[&_code]:[font:600_.78rem_var(--mono)]",
  "tw:max-[1380px]:px-2 tw:max-[1380px]:[&_code]:[font-size:.7rem]",
  "tw:[&_code]:[overflow-wrap:anywhere] tw:motion-safe:[transition:opacity_.18s]",
  "tw:hover:bg-accent-soft tw:aria-pressed:bg-accent-soft",
  "tw:focus-visible:[outline:2px_solid_var(--focus)] tw:focus-visible:[outline-offset:-2px]",
].join(" ");
const GROUP = [
  "aa-cx-cuts tw:flex tw:flex-col tw:gap-2 tw:p-2.5 tw:border tw:border-dashed tw:border-line-2 tw:rounded-xl",
  "tw:motion-safe:[transition:opacity_.18s]",
].join(" ");
const FOOT = [
  "aa-cx-role tw:flex tw:flex-wrap tw:items-center tw:gap-x-4 tw:gap-y-1.5 tw:py-3 tw:px-5 tw:border-t tw:border-line",
  "tw:text-[.83rem] tw:text-muted",
].join(" ");
const DECISIONS = {
  allowed: { icon: Check, look: "tw:text-ok", words: "allowed" },
  denied: { icon: X, look: "tw:text-bad", words: "not allowed" },
  unknown: { icon: CircleHelp, look: "tw:text-muted", words: "not known" },
};

interface CardProps {
  node: ConnectionNode;
  tools: CanvasTools;
  kind?: string;
  isFlat?: boolean;
}

function Card({ node, tools, kind, isFlat = false }: CardProps) {
  const look = `${CARD} ${isFlat ? CARD_FLAT : ""} ${tools.dimmed(node.key)}`;
  return (
    <button type="button" class={look} {...tools.bind(node.key)}>
      <CardFace node={node} kind={kind} />
    </button>
  );
}

function CutGroup({
  nodes,
  sources,
  tools,
}: {
  nodes: ConnectionNode[];
  sources: ConnectionNode[];
  tools: CanvasTools;
}) {
  if (!nodes.length) return null;
  return (
    <div class={GROUP} data-key={CUTS_KEY}>
      <span class={`tw:text-[.78rem] tw:text-muted ${tools.dimmed(CUTS_KEY)}`}>Read and cut into chunks</span>
      {nodes.map((node, index) => (
        <Card key={node.key} node={node} tools={tools} kind={`from ${sources[index]?.name ?? "this source"}`} />
      ))}
    </div>
  );
}

function FieldRow({ node, tools }: { node: ConnectionNode; tools: CanvasTools }) {
  return (
    <button type="button" class={`${FIELD} ${tools.dimmed(node.key)}`} {...tools.bind(node.key)}>
      {node.name.includes(" ") ? <b class="tw:font-semibold">{node.name}</b> : <code>{node.name}</code>}
      <span class={`tw:block tw:text-[.77rem] ${node.tone === "bad" ? "tw:text-bad" : "tw:text-muted"}`}>
        {node.note}
      </span>
    </button>
  );
}

function StoreBox({ nodes, tools }: { nodes: ConnectionNode[]; tools: CanvasTools }) {
  const store = nodes.find((node) => node.key === STORE_KEY);
  const index = nodes.find((node) => node.key === INDEX_KEY);
  const fields = nodes.filter((node) => node.lane === "field");
  if (!store) return <p class={QUIET}>No vector database is named in its settings.</p>;
  return (
    <div class={`${STORE_BOX} ${tools.dimmed(STORE_KEY)}`}>
      <Card node={store} tools={{ ...tools, dimmed: () => "" }} isFlat />
      {index ? (
        <div class={INDEX_BOX}>
          <Card node={index} tools={{ ...tools, dimmed: () => "" }} isFlat />
          {fields.map((node) => (
            <FieldRow key={node.key} node={node} tools={tools} />
          ))}
        </div>
      ) : null}
    </div>
  );
}

function ConnectionMap({ page, nodes, checks, picked, onPick }: MapProps) {
  const inLane = (...lanes: string[]) => nodes.filter((node) => lanes.includes(node.lane));
  const sources = inLane("files");
  const cards = (tools: CanvasTools, ...lanes: string[]) =>
    inLane(...lanes).map((node) => <Card key={node.key} node={node} tools={tools} />);
  return (
    <Canvas
      label={`What ${page.kb.name} is connected to`}
      wires={page.wires}
      columns={COLUMNS}
      picked={picked}
      onPick={onPick}
      drawn={nodes.map((node) => `${node.name}${node.note}`).join("|")}
      foot={<RoleFoot page={page} checks={checks} picked={picked} onPick={onPick} />}
    >
      {(tools) => (
        <>
          <Lane title="Your files">
            {sources.length ? cards(tools, "files") : <p class={QUIET}>No data source yet.</p>}
          </Lane>
          <Lane title="Made into vectors">
            <CutGroup nodes={inLane("cut")} sources={sources} tools={tools} />
            <div class="tw:mt-4">{cards(tools, "model")}</div>
          </Lane>
          <Lane title="Vector database">
            <StoreBox nodes={nodes} tools={tools} />
            {cards(tools, "beside")}
          </Lane>
          <Lane title="Who asks it">{cards(tools, "agent", "function", "here")}</Lane>
        </>
      )}
    </Canvas>
  );
}

interface MapProps {
  page: Connections;
  nodes: ConnectionNode[];
  checks: ConnectionChecks | null;
  picked: string;
  onPick: (key: string) => void;
}

function RoleFoot({ page, checks, picked, onPick }: Omit<MapProps, "nodes">) {
  if (!page.role.name) return null;
  const isRefused = checks?.role.some((check) => check.decision === "denied");
  return (
    <div class={FOOT}>
      <button type="button" class={GHOST} aria-pressed={picked === ROLE_KEY} onClick={() => onPick(ROLE_KEY)}>
        <Icon of={KeyRound} />
        Runs as an IAM role
      </button>
      <a href={rolePage(page.role.name)}>See all it can do</a>
      {!checks ? <span>Checking what it may do…</span> : null}
      {checks?.role.length ? <span class={isRefused ? "tw:text-bad" : ""}>{roleWords(checks.role)}</span> : null}
      {checks && !checks.role.length && checks.role_note ? <span>{checks.role_note}</span> : null}
    </div>
  );
}

function capitalised(words: string): string {
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** What the role may do, each with its answer; the action and resource are a line's tooltip. */
function Checks({ checks }: { checks: RoleCheck[] }) {
  if (!checks.length) return null;
  return (
    <ul
      aria-label="What its role may do"
      class="aa-cx-checks tw:flex tw:flex-col tw:gap-1.5 tw:mt-3 tw:mb-0 tw:p-0 tw:list-none tw:text-[.84rem]"
    >
      {checks.map((check) => {
        const { icon, look, words } = DECISIONS[check.decision];
        return (
          <li
            key={`${check.action}|${check.resource}`}
            class="tw:flex tw:gap-2"
            title={`${check.action} on ${check.resource}`}
          >
            <span class={`tw:flex-none ${look}`}>
              <Icon of={icon} />
            </span>
            <span class="tw:min-w-0 tw:[overflow-wrap:anywhere]">
              {`${capitalised(check.words)}: `}
              <span class={look}>{words}</span>
              {check.why ? <span class="tw:text-muted">{` (${check.why})`}</span> : null}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function roleNode(page: Connections, checks: ConnectionChecks | null): ConnectionNode {
  return {
    key: ROLE_KEY,
    lane: "role",
    icon: "key",
    name: page.role.name,
    kind: "IAM role",
    says: "What Bedrock acts as when it reads your files, calls the model and writes vectors. A sync that fails with AccessDenied is missing one of its permissions.",
    note: checks?.role.length ? roleWords(checks.role) : "",
    tone: checks?.role.some((check) => check.decision === "denied") ? "bad" : "",
    facts: [],
    opens: page.role.console
      ? [{ label: "See its policies", kind: "console", target: page.role.console, options: {} }]
      : [],
    gone: "every sync and every answer fails.",
    users: [],
  };
}

function Panel({ page, nodes, checks, picked }: Omit<MapProps, "onPick">) {
  const isRole = picked === ROLE_KEY;
  const node = isRole ? roleNode(page, checks) : (nodes.find((each) => each.key === picked) ?? nodes[0]);
  if (!node) return null;
  const own = checks?.role.filter((check) => isRole || check.node === node.key) ?? [];
  return (
    <ThingPanel node={node} kb={page.kb.name}>
      <Checks checks={own} />
      {isRole && checks?.role_note ? <p class={`${QUIET} tw:mt-2.5 tw:mb-0`}>{checks.role_note}</p> : null}
    </ThingPanel>
  );
}

function Notes({ page, checks, error }: { page: Connections; checks: ConnectionChecks | null; error: string }) {
  const problems = checks?.problems ?? [];
  const notes = [...(checks?.notes ?? []), ...(error ? [`The checks couldn't run: ${error}`] : []), ...page.notes];
  return (
    <>
      {problems.map((problem) => (
        <p key={problem} class={`${B_NOTE} aa-b-warn`}>
          {problem}
        </p>
      ))}
      {notes.map((note) => (
        <p key={note} class={`${QUIET} tw:m-0`}>
          {note}
        </p>
      ))}
    </>
  );
}

function firstPick(nodes: ConnectionNode[], asked: string): string {
  if (asked === ROLE_KEY || nodes.some((node) => node.key === asked)) return asked;
  const start = nodes.find((node) => node.tone === "bad") ?? nodes.find((node) => node.lane === "store") ?? nodes[0];
  return start?.key ?? "";
}

function Body({ page, name, asked }: { page: Connections; name: string; asked: string }) {
  const checks = useRead<ConnectionChecks>(`${connectionsAddress(name)}/checks?at=${encodeURIComponent(page.read_at)}`);
  const [picked, setPicked] = useState(firstPick(page.nodes, asked));
  const nodes = withNews(page.nodes, checks.data);
  const found = checks.error ? { news: [], role: [], role_note: "", problems: [], notes: [] } : checks.data;
  const pick = (key: string) => {
    setPicked(key);
    history.replaceState(null, "", kbPage(name, CONNECTIONS_TAB, { pick: key }));
  };
  return (
    <>
      <div class={MAP_AND_PANEL}>
        <ConnectionMap page={page} nodes={nodes} checks={found} picked={picked} onPick={pick} />
        <Panel page={page} nodes={nodes} checks={found} picked={picked} />
      </div>
      <Notes page={page} checks={found} error={checks.error} />
    </>
  );
}

/** The Connections tab of knowledge base `name`'s page. */
export function ConnectionsTab({ name, args }: { name: string; args: Record<string, string> }) {
  const [readings, setReadings] = useState(0);
  const base = connectionsAddress(name);
  const read = useRead<Connections>(readings ? `${base}?refresh=true&n=${readings}` : base);
  const page = read.data;
  return (
    <div class={`${OV} aa-cx`}>
      <div class="tw:flex tw:items-start tw:gap-3">
        <div class="tw:min-w-0">
          <h2 class="tw:m-0 tw:text-[1.2rem] tw:font-semibold">{page?.headline ?? "What it's connected to"}</h2>
          <p class="tw:mt-0.5 tw:mb-0 tw:text-muted tw:text-[.92rem]">
            Files on the left become answers on the right. Point at anything to light up its path; click it to see what
            it is and open it.
          </p>
        </div>
        <span class="tw:ml-auto" />
        {page ? <span class={`${QUIET} tw:whitespace-nowrap tw:mt-1.5`}>{`Read ${readAgo(page.read_at)}`}</span> : null}
        <button type="button" class={GHOST} disabled={read.reading} onClick={() => setReadings(readings + 1)}>
          <Icon of={RotateCw} />
          {read.reading ? "Reading…" : "Read again"}
        </button>
      </div>
      {read.error ? <Trouble>{`Couldn't read what ${name} is connected to: ${read.error}`}</Trouble> : null}
      {!page && read.reading ? (
        <Waiting service="bedrock_kb">Reading its settings, its files and the region's agents…</Waiting>
      ) : null}
      {page ? <Body key={page.read_at} page={page} name={name} asked={args.pick ?? ""} /> : null}
    </div>
  );
}
