/**
 * SageMaker's pages, loaded with import() the first time one opens, so the app's first load carries none of them (the
 * first load stays under the size budget in .claude/skills/web/SKILL.md).
 */

import type { ComponentType } from "preact";
import { useEffect, useState } from "preact/hooks";
import type { Service } from "../../api/types";
import type { Route } from "../../lib/route";
import { QUIET } from "../look";

interface TabProps {
  service: Service;
  args: Record<string, string>;
  tabKey: string;
}

interface JobProps {
  service: Service;
  route: Route;
}

function LazyTab(props: TabProps) {
  const [page, setPage] = useState<ComponentType<TabProps> | null>(null);
  useEffect(() => {
    import("./SageMakerPage").then((module) => setPage(() => module.SageMakerPage));
  }, []);
  if (!page) return <p class={QUIET}>Opening SageMaker…</p>;
  const Page = page;
  return <Page {...props} />;
}

/** The page drawn on tab `key`, as the component a service page is (ui/pages.ts). */
export function sagemakerTabPage(key: string): ComponentType<{ service: Service; args: Record<string, string> }> {
  return function TabPage({ service, args }) {
    return <LazyTab service={service} args={args} tabKey={key} />;
  };
}

/** The page of the training job `route` names, once its code has loaded. */
export function LazyTrainingJobPage(props: JobProps) {
  const [page, setPage] = useState<ComponentType<JobProps> | null>(null);
  useEffect(() => {
    import("./JobPage").then((module) => setPage(() => module.TrainingJobPage));
  }, []);
  if (!page) return <p class={QUIET}>Opening the training job…</p>;
  const Page = page;
  return <Page {...props} />;
}
