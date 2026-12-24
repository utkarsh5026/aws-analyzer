/**
 * The connection maps and a file followed into the index, loaded with import() the first time one opens, so the app's
 * first load carries none of them (the first load stays under the size budget in .claude/skills/web/SKILL.md).
 */

import type { ComponentType } from "preact";
import { useEffect, useState } from "preact/hooks";
import type { KbFile } from "../../api/kb";
import type { Service } from "../../api/types";
import { QUIET } from "../look";

function useLoaded<Props>(load: () => Promise<ComponentType<Props>>): ComponentType<Props> | null {
  const [loaded, setLoaded] = useState<ComponentType<Props> | null>(null);
  useEffect(() => {
    load().then((component) => setLoaded(() => component));
  }, []);
  return loaded;
}

const OPENING = <p class={QUIET}>Opening the map…</p>;

interface TabProps {
  name: string;
  args: Record<string, string>;
}

/** A knowledge base's Connections tab. */
export function LazyConnectionsTab(props: TabProps) {
  const Tab = useLoaded<TabProps>(() => import("./ConnectionsTab").then((module) => module.ConnectionsTab));
  return Tab ? <Tab {...props} /> : OPENING;
}

/** The region's map. */
export function LazyRegionConnections({ args }: { service: Service; args: Record<string, string> }) {
  const Page = useLoaded<{ args: Record<string, string> }>(() =>
    import("./RegionConnections").then((module) => module.RegionConnections),
  );
  return Page ? <Page args={args} /> : OPENING;
}

interface TraceProps {
  kb: string;
  file: KbFile;
  args: Record<string, string>;
  previous: KbFile | null;
  next: KbFile | null;
}

/** A file followed into the index. */
export function LazyFileTrace(props: TraceProps) {
  const Trace = useLoaded<TraceProps>(() => import("./FileTrace").then((module) => module.FileTrace));
  return Trace ? <Trace {...props} /> : OPENING;
}
