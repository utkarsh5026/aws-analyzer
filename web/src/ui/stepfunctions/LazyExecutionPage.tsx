/**
 * An execution's own page, loaded with import() the first time one opens, so the app's first load carries none of its
 * graph or log (the first load stays under the size budget in .claude/skills/web/SKILL.md).
 */

import type { ComponentType } from "preact";
import { useEffect, useState } from "preact/hooks";
import type { Service } from "../../api/types";
import type { Route } from "../../lib/route";
import { QUIET } from "../look";

interface ExecutionPageProps {
  service: Service;
  route: Route;
}

/** The page of the execution `route` names, once its code has loaded. */
export function LazyExecutionPage(props: ExecutionPageProps) {
  const [page, setPage] = useState<ComponentType<ExecutionPageProps> | null>(null);
  useEffect(() => {
    import("./ExecutionPage").then((module) => setPage(() => module.ExecutionPage));
  }, []);
  if (!page) return <p class={QUIET}>Opening the execution…</p>;
  const Page = page;
  return <Page key={`${props.route.args.machine}|${props.route.name}`} {...props} />;
}
