/**
 * The services down the side, and the commands of the one that's open, by group. Its button folds it to a rail of the
 * services' icons (each name its tooltip) and opens it again, as does a click on a service's icon in the rail.
 */

import type { Service } from "../api/types";
import { byGroup } from "../lib/find";
import { routeFor } from "../lib/route";
import { catalog, currentRoute, openSide, sideFolded, toggleSide } from "../state";
import { ServiceIcon } from "./bits";
import { GroupName } from "./GroupName";
import { pagesOf } from "./pages";

function CommandList({ service, current }: { service: Service; current: string }) {
  return (
    <div class="aa-cmds">
      {pagesOf(service.key).map((page) => (
        <a
          key={page.name}
          class={`aa-cmd aa-page-link${page.name === current ? " aa-on" : ""}`}
          href={`#/${service.key}/${page.name}`}
          title={page.about}
        >
          {page.title}
        </a>
      ))}
      {[...byGroup(service.commands)].map(([group, commands]) => [
        <h4 key={group}>
          <GroupName group={group} />
        </h4>,
        ...commands.map((command) => (
          <a
            key={command.name}
            class={`aa-cmd${command.name === current ? " aa-on" : ""}`}
            href={routeFor(service.key, command.name)}
            title={command.about}
          >
            {command.name}
          </a>
        )),
      ])}
    </div>
  );
}

export function Side() {
  const route = currentRoute();
  const services = catalog.value?.services ?? [];
  const folded = sideFolded.value;
  return (
    <nav class={`aa-side${folded ? " aa-folded" : ""}`} id="side" aria-label="Services">
      <button
        type="button"
        class="aa-side-fold"
        onClick={toggleSide}
        aria-expanded={!folded}
        aria-controls="side"
        title={folded ? "Show the services" : "Hide the services"}
      >
        <span aria-hidden="true">{folded ? "»" : "«"}</span>
        <span class="aa-side-fold-text">{folded ? "Show" : "Hide"}</span>
      </button>
      {services.map((service) => {
        const isOpen = service.key === route.service;
        return [
          <a
            key={service.key}
            class={`aa-svc${isOpen ? " aa-on" : ""}`}
            href={`#/${service.key}`}
            title={folded ? service.title : undefined}
            aria-label={folded ? service.title : undefined}
            onClick={folded ? openSide : undefined}
          >
            <ServiceIcon service={service} />
            <span>{service.title}</span>
          </a>,
          isOpen && !folded ? (
            <CommandList key={`${service.key}-commands`} service={service} current={route.command} />
          ) : null,
        ];
      })}
    </nav>
  );
}
