/**
 * A state machine's page, loaded with import() the first time one opens, so the app's first load carries none of its
 * graph or panels (the first load stays under the size budget in .claude/skills/web/SKILL.md).
 */

import type { ComponentType } from "preact";
import { useEffect, useState } from "preact/hooks";
import type { Service } from "../../api/types";
import type { Route } from "../../lib/route";
import { QUIET } from "../look";

interface MachinePageProps {
  service: Service;
  route: Route;
}

/** The page of the state machine `route` names, once its code has loaded. */
export function LazyMachinePage(props: MachinePageProps) {
  const [page, setPage] = useState<ComponentType<MachinePageProps> | null>(null);
  useEffect(() => {
    import("./MachinePage").then((module) => setPage(() => module.MachinePage));
  }, []);
  if (!page) return <p class={QUIET}>Opening the state machine…</p>;
  const Page = page;
  return <Page {...props} />;
}
