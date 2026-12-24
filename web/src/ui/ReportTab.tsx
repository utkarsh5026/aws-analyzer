/**
 * A thing's page tab drawn by a command's report (a function's Overview, a knowledge base's Syncs): the command run
 * once when the tab opens, with the page's options as its form texts, and kept under the command's own address, so
 * the command's page shows the same report without asking AWS again. A call in the report goes where the page says
 * (its tab on the same page), else runs in place.
 */

import { useEffect } from "preact/hooks";
import type { Command, Service } from "../api/types";
import type { Action } from "../blocks/types";
import { routeFor } from "../lib/route";
import { pagesOfReports } from "../tabActivity";
import { Result } from "./Result";
import { useRuns } from "./useRuns";

export interface ReportTabProps {
  service: Service;
  command: Command;
  /** The command's form texts. */
  formTexts: Record<string, string>;
  /** Where a call in the report goes on this page, or null to run it in place. */
  pageFor: (action: Action) => string | null;
}

export function ReportTab({ service, command, formTexts, pageFor }: ReportTabProps) {
  const target = routeFor(service.key, command.name, { ...formTexts, run: "1" });
  const { shown, runForm, runCall, stop } = useRuns(service, command, target);

  useEffect(() => {
    pagesOfReports.set(target, location.hash);
    runForm(false);
  }, [target]);

  const onAction = (action: Action) => {
    const page = pageFor(action);
    if (page) location.hash = page;
    else runCall(action.call);
  };
  return <Result shown={shown} service={service} onAgain={() => runForm(true)} onStop={stop} onAction={onAction} />;
}
