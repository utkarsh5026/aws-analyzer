/**
 * A Lambda function's own page (`#/lambda_functions/@function/orders-etl`): its name and what the search already
 * knows about it, then its tabs. Errors (ErrorsTab: its errors as data, drawn with Recharts) and Logs (RunsTab) are
 * the page's own; Overview, Performance and Code are its commands' reports (function_info, performance, code), each
 * run once when its tab opens and kept under the command's address, so the command's page shows the same report
 * without asking AWS again. A call in a report about this function opens its tab here, so following a failure from
 * its cause to its run stays on one page.
 */

import { useEffect } from "preact/hooks";
import type { Command, Resource, Service } from "../api/types";
import { copyText } from "../blocks/actions";
import type { Action } from "../blocks/types";
import {
  commandArguments,
  FUNCTION_TABS,
  functionPage,
  LAMBDA,
  type PageTab,
  pageForAction,
  tabOf,
} from "../lib/pages";
import { type Route, routeFor } from "../lib/route";
import { indexes } from "../state";
import { ServiceIcon } from "./bits";
import { ErrorsTab } from "./ErrorsTab";
import { Result } from "./Result";
import { RunsTab } from "./RunsTab";
import { useRuns } from "./useRuns";

const MOST_FACTS = 5;
const ERRORS_TAB = "errors";

function knownResource(name: string): Resource | undefined {
  return indexes.value.get(LAMBDA)?.resources.find((resource) => resource.name === name);
}

function Facts({ name }: { name: string }) {
  const facts = knownResource(name)?.facts.slice(0, MOST_FACTS) ?? [];
  if (!facts.length) return null;
  return (
    <dl class="aa-pagefacts">
      {facts.map((fact) => (
        <div key={fact.label}>
          <dt>{fact.label}</dt>
          <dd>{fact.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function TabBar({ name, picked }: { name: string; picked: PageTab }) {
  return (
    <nav class="aa-pagetabs" aria-label={`${name}'s tabs`}>
      {FUNCTION_TABS.map((tab) => (
        <a
          key={tab.key}
          href={functionPage(name, tab.key)}
          class={tab.key === picked.key ? "aa-on" : ""}
          aria-current={tab.key === picked.key ? "page" : undefined}
        >
          {tab.label}
        </a>
      ))}
    </nav>
  );
}

interface ReportTabProps {
  service: Service;
  command: Command;
  name: string;
  args: Record<string, string>;
}

function ReportTab({ service, command, name, args }: ReportTabProps) {
  const formTexts = commandArguments(name, args);
  const target = routeFor(service.key, command.name, { ...formTexts, run: "1" });
  const { shown, runForm, runCall, stop } = useRuns(service, command, target);

  useEffect(() => {
    runForm(false);
  }, [target]);

  const onAction = (action: Action) => {
    const page = pageForAction(name, action);
    if (page) location.hash = page;
    else runCall(action.call);
  };
  return <Result shown={shown} service={service} onAgain={() => runForm(true)} onStop={stop} onAction={onAction} />;
}

function TabBody({ service, route, tab }: { service: Service; route: Route; tab: PageTab }) {
  if (tab.key === ERRORS_TAB) return <ErrorsTab key={route.name} name={route.name} args={route.args} />;
  if (!tab.command)
    return <RunsTab key={`${route.name}|${JSON.stringify(route.args)}`} name={route.name} args={route.args} />;
  const command = service.commands.find((each) => each.name === tab.command);
  if (!command) return <p class="aa-quiet">{`The page doesn't offer ${tab.command}(), which draws ${tab.label}.`}</p>;
  return (
    <ReportTab
      key={`${tab.key}|${JSON.stringify(route.args)}`}
      service={service}
      command={command}
      name={route.name}
      args={route.args}
    />
  );
}

export function FunctionPage({ service, route }: { service: Service; route: Route }) {
  const name = route.name;
  const tab = tabOf(route.args);
  return (
    <>
      <div class="aa-head aa-pagehead">
        <p class="aa-crumbs">
          <a href="#/">Services</a>
          {" › "}
          <a href={`#/${service.key}`}>{service.title}</a>
          {" › function"}
        </p>
        <h1 class="aa-pagetitle">
          <ServiceIcon service={service} />
          <code>{name}</code>
          <button
            class="aa-ghost"
            type="button"
            title="Copy the call that shows this function in a notebook cell"
            onClick={() => copyText(`ui.function_info('${name}')`)}
          >
            Copy as cell
          </button>
        </h1>
        <Facts name={name} />
      </div>
      <TabBar name={name} picked={tab} />
      <TabBody service={service} route={route} tab={tab} />
    </>
  );
}
