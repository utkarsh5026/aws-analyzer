/**
 * The ECS service list and a service's page, loaded with import() the first time one opens, so the app's first load
 * carries none of them (it stays under the size budget in .claude/skills/web/SKILL.md).
 */

import type { ComponentType } from "preact";
import { useEffect, useState } from "preact/hooks";
import type { Service } from "../../api/types";
import type { Route } from "../../lib/route";
import { QUIET } from "../look";

interface ListProps {
  service: Service;
  args: Record<string, string>;
}

interface PageProps {
  service: Service;
  route: Route;
}

/** The service list, once its code has loaded. */
export function LazyEcsList(props: ListProps) {
  const [page, setPage] = useState<ComponentType<ListProps> | null>(null);
  useEffect(() => {
    import("./EcsList").then((module) => setPage(() => module.EcsList));
  }, []);
  if (!page) return <p class={QUIET}>Opening the services…</p>;
  const Page = page;
  return <Page {...props} />;
}

/** A service's page, once its code has loaded. */
export function LazyEcsPage(props: PageProps) {
  const [page, setPage] = useState<ComponentType<PageProps> | null>(null);
  useEffect(() => {
    import("./EcsPage").then((module) => setPage(() => module.EcsPage));
  }, []);
  if (!page) return <p class={QUIET}>Opening its page…</p>;
  const Page = page;
  return <Page {...props} />;
}
