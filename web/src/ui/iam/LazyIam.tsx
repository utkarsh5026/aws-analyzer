/**
 * The IAM role list and a role's page, loaded with import() the first time one opens, so the app's first load carries
 * none of them (it stays under the size budget in .claude/skills/web/SKILL.md).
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

/** The role list, once its code has loaded. */
export function LazyRoleList(props: ListProps) {
  const [page, setPage] = useState<ComponentType<ListProps> | null>(null);
  useEffect(() => {
    import("./RoleList").then((module) => setPage(() => module.RoleList));
  }, []);
  if (!page) return <p class={QUIET}>Opening the roles…</p>;
  const Page = page;
  return <Page {...props} />;
}

/** A role's page, once its code has loaded. */
export function LazyRolePage(props: PageProps) {
  const [page, setPage] = useState<ComponentType<PageProps> | null>(null);
  useEffect(() => {
    import("./RolePage").then((module) => setPage(() => module.RolePage));
  }, []);
  if (!page) return <p class={QUIET}>Opening its page…</p>;
  const Page = page;
  return <Page {...props} />;
}
