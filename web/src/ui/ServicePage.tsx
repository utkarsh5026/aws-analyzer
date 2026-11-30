/**
 * A service's page: what needs attention in it (checked when the page opens, only this service read), what's live in
 * it (Lambda: what's running now), then its commands by group, each a card that opens its form.
 */

import type { ComponentType } from "preact";
import type { Service } from "../api/types";
import { byGroup } from "../lib/find";
import { routeFor } from "../lib/route";
import { NeedsAttention } from "./Attention";
import { Crumbs } from "./bits";
import { GroupName } from "./GroupName";
import { LiveActivity } from "./LiveActivity";
import { pagesOf } from "./pages";

const LIVE_PANELS: Record<string, ComponentType> = { lambda_functions: LiveActivity };

export function ServicePage({ service }: { service: Service }) {
  const viewName = service.title === "S3" ? "S3View" : "its View";
  const Live = LIVE_PANELS[service.key];
  return (
    <>
      <div class="aa-head">
        <Crumbs service={service} />
        <h1>{service.title}</h1>
        <p class="aa-lede">
          {`${service.commands.length} commands, the same as ${viewName} has in a notebook. Each one only reads.`}
        </p>
      </div>
      {pagesOf(service.key).length ? (
        <div class="aa-cards aa-page-cards">
          {pagesOf(service.key).map((page) => (
            <a key={page.name} class="aa-card aa-page-card" href={`#/${service.key}/${page.name}`}>
              <strong>{page.title}</strong>
              <p>{page.about}</p>
            </a>
          ))}
        </div>
      ) : null}
      <NeedsAttention service={service} />
      {Live ? <Live /> : null}
      {[...byGroup(service.commands)].map(([group, commands]) => [
        <h2 key={`${group}-title`} class="aa-group">
          <GroupName group={group} />
        </h2>,
        <div key={group} class="aa-cards">
          {commands.map((command) => (
            <a key={command.name} class="aa-card" href={routeFor(service.key, command.name)}>
              <code>{`${command.name}()`}</code>
              <p>{command.about}</p>
            </a>
          ))}
        </div>,
      ])}
    </>
  );
}
