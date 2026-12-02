/**
 * The side: a rail of the services' icons (each name its tooltip), and beside it the open service's pages and commands
 * by group, each called by its plain title with the method name a notebook types beside it. Its button folds the
 * commands away, leaving the rail, and opens them again, as does a click on a service's icon in the folded rail.
 */

import type { Service } from "../api/types";
import { byGroup } from "../lib/find";
import { routeFor } from "../lib/route";
import { catalog, currentRoute, openSide, sideFolded, toggleSide } from "../state";
import { ServiceIcon } from "./bits";
import { GroupName } from "./GroupName";
import { pagesOf } from "./pages";

function CommandLink({
  service,
  name,
  title,
  about,
  current,
}: {
  service: Service;
  name: string;
  title: string;
  about: string;
  current: string;
}) {
  return (
    <a class={`aa-cmd${name === current ? " aa-on" : ""}`} href={routeFor(service.key, name)} title={about}>
      <span class="aa-cmd-title">{title}</span>
      {title === name ? null : <code>{name}</code>}
    </a>
  );
}

function CommandList({ service, current }: { service: Service; current: string }) {
  const pages = pagesOf(service.key);
  return (
    <div class="aa-cmds">
      {pages.length ? <p class="aa-cmds-label">Pages</p> : null}
      {pages.map((page) => (
        <a
          key={page.name}
          class={`aa-cmd aa-page-link${page.name === current ? " aa-on" : ""}`}
          href={`#/${service.key}/${page.name}`}
          title={page.about}
        >
          <span class="aa-cmd-title">{page.title}</span>
        </a>
      ))}
      {[...byGroup(service.commands)].map(([group, commands]) => [
        <h4 key={group}>
          <GroupName group={group} />
        </h4>,
        ...commands.map((command) => (
          <CommandLink
            key={command.name}
            service={service}
            name={command.name}
            title={command.title || command.name}
            about={command.about}
            current={current}
          />
        )),
      ])}
    </div>
  );
}

function FoldButton({ folded }: { folded: boolean }) {
  return (
    <button
      type="button"
      class="aa-side-fold"
      onClick={toggleSide}
      aria-expanded={!folded}
      aria-controls="side"
      aria-label={folded ? "Show the commands" : "Hide the commands"}
      title={folded ? "Show the commands" : "Hide the commands"}
    >
      <span aria-hidden="true">{folded ? "»" : "«"}</span>
    </button>
  );
}

export function Side() {
  const route = currentRoute();
  const services = catalog.value?.services ?? [];
  const folded = sideFolded.value;
  const open = services.find((service) => service.key === route.service);
  return (
    <nav class={`aa-side${folded ? " aa-folded" : ""}`} id="side" aria-label="Services">
      <div class="aa-rail">
        {folded ? <FoldButton folded /> : null}
        {services.map((service) => (
          <a
            key={service.key}
            class={`aa-svc${service.key === route.service ? " aa-on" : ""}`}
            href={`#/${service.key}`}
            title={service.title}
            onClick={folded ? openSide : undefined}
          >
            <ServiceIcon service={service} />
            <span class="aa-sr">{service.title}</span>
          </a>
        ))}
      </div>
      {open && !folded ? (
        <div class="aa-panel">
          <div class="aa-panel-head">
            <a href={`#/${open.key}`}>{open.title}</a>
            <FoldButton folded={false} />
          </div>
          <CommandList service={open} current={route.command} />
        </div>
      ) : null}
    </nav>
  );
}
