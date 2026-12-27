/**
 * What a call in a finding does on a state machine's page and an execution's: open its place on the state machine's
 * page, else its command's report.
 */

import type { Service } from "../../api/types";
import type { Action } from "../../blocks/types";
import type { DayWindow } from "../../lib/dayWindow";
import { formTextsOf } from "../../lib/kbPages";
import { machinePageForAction, STEPFUNCTIONS } from "../../lib/machinePage";
import { routeFor } from "../../lib/route";

/** The commands the page offers, and what running one does, for the state machine `names` names. */
export function useMachineActions(service: Service, names: string[], days: DayWindow) {
  const offered = new Set(service.commands.map((command) => command.name));
  const run = (action: Action) => {
    const onPage = machinePageForAction(names, action, days);
    const command = service.commands.find((each) => each.name === action.command);
    const texts = command ? formTextsOf(command, action) : null;
    const route = onPage ?? (command && texts ? routeFor(STEPFUNCTIONS, command.name, { ...texts, run: "1" }) : null);
    if (route) location.hash = route;
  };
  return { offered, run };
}
