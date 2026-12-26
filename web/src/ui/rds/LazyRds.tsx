/**
 * The RDS list and a database's page, loaded with import() the first time one opens, so the app's first load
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

/** The list, once its code has loaded. */
export function LazyDatabaseList(props: ListProps) {
  const [page, setPage] = useState<ComponentType<ListProps> | null>(null);
  useEffect(() => {
    import("./DatabaseList").then((module) => setPage(() => module.DatabaseList));
  }, []);
  if (!page) return <p class={QUIET}>Opening the databases…</p>;
  const Page = page;
  return <Page {...props} />;
}

/** A database's page, once its code has loaded. */
export function LazyDatabasePage(props: PageProps) {
  const [page, setPage] = useState<ComponentType<PageProps> | null>(null);
  useEffect(() => {
    import("./DatabasePage").then((module) => setPage(() => module.DatabasePage));
  }, []);
  if (!page) return <p class={QUIET}>Opening its page…</p>;
  const Page = page;
  return <Page {...props} />;
}
