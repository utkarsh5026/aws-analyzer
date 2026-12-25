/**
 * The Glue job list, a job's page and a run's, loaded with import() the first time one opens, so the app's first load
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

/** The job list, once its code has loaded. */
export function LazyGlueList(props: ListProps) {
  const [page, setPage] = useState<ComponentType<ListProps> | null>(null);
  useEffect(() => {
    import("./GlueList").then((module) => setPage(() => module.GlueList));
  }, []);
  if (!page) return <p class={QUIET}>Opening the jobs…</p>;
  const Page = page;
  return <Page {...props} />;
}

/** A job's page, once its code has loaded. */
export function LazyJobPage(props: PageProps) {
  const [page, setPage] = useState<ComponentType<PageProps> | null>(null);
  useEffect(() => {
    import("./JobPage").then((module) => setPage(() => module.JobPage));
  }, []);
  if (!page) return <p class={QUIET}>Opening its page…</p>;
  const Page = page;
  return <Page {...props} />;
}

/** A run's page, once its code has loaded. */
export function LazyJobRunPage(props: PageProps) {
  const [page, setPage] = useState<ComponentType<PageProps> | null>(null);
  useEffect(() => {
    import("./RunPage").then((module) => setPage(() => module.RunPage));
  }, []);
  if (!page) return <p class={QUIET}>Opening the run…</p>;
  const Page = page;
  return <Page {...props} />;
}
