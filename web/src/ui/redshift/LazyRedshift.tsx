/**
 * The Redshift list and a warehouse's page, loaded with import() the first time one opens, so the app's first load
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

/** the list, once its code has loaded. */
export function LazyWarehouseList(props: ListProps) {
  const [page, setPage] = useState<ComponentType<ListProps> | null>(null);
  useEffect(() => {
    import("./WarehouseList").then((module) => setPage(() => module.WarehouseList));
  }, []);
  if (!page) return <p class={QUIET}>Opening the warehouses…</p>;
  const Page = page;
  return <Page {...props} />;
}

/** A warehouse's page, once its code has loaded. */
export function LazyWarehousePage(props: PageProps) {
  const [page, setPage] = useState<ComponentType<PageProps> | null>(null);
  useEffect(() => {
    import("./WarehousePage").then((module) => setPage(() => module.WarehousePage));
  }, []);
  if (!page) return <p class={QUIET}>Opening its page…</p>;
  const Page = page;
  return <Page {...props} />;
}
