/**
 * A Lambda run's own page, loaded with import() the first time one opens, so the app's first load carries none of it
 * (the first load stays under the size budget in .claude/skills/web/SKILL.md).
 */

import type { ComponentType } from "preact";
import { useEffect, useState } from "preact/hooks";
import type { Service } from "../../../api/types";
import type { Route } from "../../../lib/route";
import { QUIET } from "../../look";

interface RunPageProps {
  service: Service;
  route: Route;
}

/** The page of the run `route` names, once its code has loaded. */
export function LazyRunPage(props: RunPageProps) {
  const [page, setPage] = useState<ComponentType<RunPageProps> | null>(null);
  useEffect(() => {
    import("./RunPage").then((module) => setPage(() => module.RunPage));
  }, []);
  if (!page) return <p class={QUIET}>Opening the run…</p>;
  const Page = page;
  return <Page key={`${props.route.args.function}|${props.route.name}`} {...props} />;
}
