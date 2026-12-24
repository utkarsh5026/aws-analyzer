/**
 * The quick look beside the search's results: what the listing already said about the line picked (its facts), what
 * its service's check found about it when the service was checked, and how to open it. It reads nothing: a service
 * not checked yet says so, and opening its page is the click that checks it.
 */

import { ExternalLink } from "lucide-preact";
import { useState } from "preact/hooks";
import type { Resource, Service } from "../api/types";
import { concernsAbout } from "../lib/attention";
import { callText } from "../lib/call";
import { browseRoute } from "../lib/folder";
import { openRoute } from "../lib/pages";
import { attentions, openInNewTab, reports } from "../state";
import { ConcernLine } from "./Attention";
import { ServiceIcon } from "./bits";
import { Icon } from "./Icon";
import { GHOST, LABEL, QUIET, RUN } from "./look";
import { checkPlace } from "./pages";

const FACTS = [
  "aa-facts tw:grid tw:grid-cols-[max-content_minmax(0,1fr)] tw:gap-[4px_14px] tw:m-0 tw:text-[.85rem]",
  "tw:[&_div]:contents tw:[&_dt]:text-muted tw:[&_dd]:m-0 tw:[&_dd]:[overflow-wrap:anywhere]",
].join(" ");
const LOOK_CHECK = "aa-look-check tw:[&]:text-[.86rem] tw:[&_a]:text-accent";
const LOOK = [
  "aa-look tw:sticky tw:top-17.5 tw:flex tw:flex-col tw:gap-3.5 tw:py-4.5 tw:px-5 tw:border",
  "tw:border-line tw:rounded-2xl tw:bg-surface tw:[box-shadow:var(--shadow)] tw:[&_p]:m-0",
  "tw:[@media(max-width:1100px)]:static",
].join(" ");
const LOOK_HEAD = [
  "aa-look-head tw:flex tw:gap-3 tw:items-center tw:[&_img]:w-9 tw:[&_img]:h-9",
  "tw:[&:is(html_*)_img]:rounded-lg",
].join(" ");

const COPIED_SHOWN_MS = 1600;
const MOST_CONCERNS = 3;

/** Where a resource's report opens, run at once. */
export function openTarget(service: string, resource: Resource): string {
  return openRoute(service, resource.command, resource.arguments);
}

/** The resource's report as a notebook cell: 'ui.function_info('orders-etl')'. */
function cellFor(service: Service, resource: Resource): string {
  const command = service.commands.find((each) => each.name === resource.command);
  return command ? `ui.${callText(command, resource.arguments)}` : `ui.${resource.command}()`;
}

function CopyCell({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), COPIED_SHOWN_MS);
    } catch {
      setCopied(false);
    }
  };
  return (
    <button type="button" class={GHOST} title={text} onClick={copy}>
      {copied ? "Copied" : "Copy as cell"}
    </button>
  );
}

function Facts({ resource }: { resource: Resource }) {
  if (!resource.facts.length) {
    return <p class={QUIET}>{`Its listing gives only the name: ${resource.command}() reads the rest.`}</p>;
  }
  return (
    <dl class={FACTS}>
      {resource.facts.map((fact) => (
        <div key={fact.label}>
          <dt>{fact.label}</dt>
          <dd>{fact.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function WhatTheCheckSaid({ service, resource }: { service: Service; resource: Resource }) {
  if (!service.checkable) return null;
  const attention = attentions.value.get(service.key);
  const place = checkPlace(service);
  if (!attention && !place) return null;
  if (!attention) {
    return (
      <p class={`${LOOK_CHECK} ${QUIET}`}>
        {`${service.title} hasn't been checked yet. `}
        <a href={place}>{`Check ${service.title}`}</a>
        {` for what needs attention (only ${service.title} is read).`}
      </p>
    );
  }
  const about = concernsAbout(attention, resource.name);
  if (!about.length) {
    return (
      <p class={`${LOOK_CHECK} aa-good tw:[&]:text-ok`}>{`${attention.call} found nothing about ${resource.name}.`}</p>
    );
  }
  const shown = about.slice(0, MOST_CONCERNS);
  const left = about.length - shown.length;
  return (
    <div class={LOOK_CHECK}>
      <p class={LABEL}>{`What ${attention.call} found`}</p>
      <ul class="aa-concerns tw:mt-3 tw:mx-0 tw:mb-0 tw:p-0 tw:list-none aa-concerns-small tw:[&]:m-0">
        {shown.map((concern) => (
          <ConcernLine
            key={`${concern.level}.${concern.headline}`}
            service={service}
            concern={concern}
            only={resource.name}
          />
        ))}
      </ul>
      {left > 0 ? <a href={place || `#/${service.key}`}>{`${left} more about ${service.title}`}</a> : null}
    </div>
  );
}

/** The preview of the result picked, with Open (as Enter does), ↗ New tab and Copy as cell. */
export function QuickLook({ service, resource }: { service: Service; resource: Resource | undefined }) {
  if (!resource) return null;
  const target = openTarget(service.key, resource);
  const isKept = reports.has(target);
  return (
    <aside class={LOOK} aria-label={`Quick look at ${resource.name}`}>
      <div class={LOOK_HEAD}>
        <ServiceIcon service={service} />
        <div>
          <p class="aa-look-name tw:[font:600_.98rem_var(--mono)] tw:[overflow-wrap:anywhere]">{resource.name}</p>
          <p class={QUIET}>{`${resource.kind} · ${service.title}`}</p>
        </div>
      </div>
      <Facts resource={resource} />
      <WhatTheCheckSaid service={service} resource={resource} />
      <div class="aa-look-actions tw:flex tw:flex-wrap tw:items-center tw:gap-2">
        <a class={`${RUN} aa-run-link tw:[&]:inline-block tw:no-underline tw:text-[.88rem]`} href={target}>
          {`Open ${resource.command}()`}
        </a>
        {resource.kind === "bucket" ? (
          <a class={GHOST} href={browseRoute({ uri: `s3://${resource.name}/` })}>
            Browse its folders
          </a>
        ) : null}
        <button type="button" class={GHOST} onClick={() => openInNewTab(target)}>
          <Icon of={ExternalLink} />
          New tab
        </button>
        <CopyCell text={cellFor(service, resource)} />
      </div>
      <p class={`${QUIET} aa-look-hint tw:[&]:text-[.78rem]`}>
        {isKept ? "Opened earlier: its report shows at once. " : ""}
        Enter opens it, ↑ ↓ pick another.
      </p>
    </aside>
  );
}
