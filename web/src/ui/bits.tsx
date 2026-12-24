/** Small pieces every part of the page uses. */

import type { ComponentChildren } from "preact";
import type { Service } from "../api/types";
import { homeOf } from "../lib/bedrock";
import { groupTitle } from "../lib/groupTitle";
import { CRUMBS, GHOST } from "./look";

const ICON_SIZE = 22;

/** A service's AWS architecture icon. */
export function ServiceIcon({ service }: { service: Service }) {
  return <img src={`static/icons/${service.icon}.svg`} alt="" width={ICON_SIZE} height={ICON_SIZE} />;
}

/** The breadcrumbs above a page's title: 'Services › S3 › Explore a folder'. */
export function Crumbs({ service, group }: { service?: Service; group?: string }) {
  if (!service) return null;
  return (
    <p class={CRUMBS}>
      <a href="#/">Services</a>
      {" › "}
      {group ? <a href={`#/${homeOf(service.key)}`}>{service.title}</a> : service.title}
      {group ? " › " : null}
      {group ? groupTitle(group).words : null}
    </p>
  );
}

/** A link, or the same face greyed out when there's nowhere to go (`href` is ''). */
export function MaybeLink({ href, label, title }: { href: string; label: ComponentChildren; title?: string }) {
  if (!href) {
    return (
      <span class={`${GHOST} aa-off`} aria-disabled="true" title={title}>
        {label}
      </span>
    );
  }
  return (
    <a class={GHOST} href={href} title={title}>
      {label}
    </a>
  );
}
