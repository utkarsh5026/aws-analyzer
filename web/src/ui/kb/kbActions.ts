/**
 * What a call named in a sentence of a knowledge base's page does when it's clicked: it goes to its place on the page
 * (a file, a sync, a search), else to its command's page. Every tab gives this to ActionsContext.
 */

import type { Service } from "../../api/types";
import type { ReportActions } from "../../blocks/actions";
import type { Action } from "../../blocks/types";
import { kbActionRoute } from "../../lib/kbPages";

export function kbActions(name: string, service: Service): ReportActions {
  return {
    offered: new Set(service.commands.map((command) => command.name)),
    run: (action: Action) => {
      const route = kbActionRoute(name, action, service.commands);
      if (route) location.hash = route;
    },
  };
}

/** What a link to a finding's place says. */
export function kbFixLabel(action: Action): string {
  return action.command === "syncs" ? "Open Syncs" : "Open Files";
}
