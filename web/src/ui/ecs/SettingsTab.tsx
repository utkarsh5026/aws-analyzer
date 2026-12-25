/**
 * The Settings tab: each container of its task definition (image, logs, health check, ports, the names of its
 * environment variables and secrets, never a value), then how the service is deployed, its network and its roles.
 */

import type { ComponentChildren } from "preact";
import type { EcsContainer, EcsPage } from "../../api/ecs";
import { dateWords } from "../../lib/ecs";
import { groupLinesPage } from "../../lib/logsPage";
import { OV_PANEL, OV_PANEL_HEAD, QUIET } from "../look";
import { RoleName } from "../RoleName";

const FACTS = [
  "tw:grid tw:grid-cols-[11em_minmax(0,1fr)] tw:gap-x-4 tw:gap-y-2 tw:m-0 tw:text-[.88rem] tw:[&_dt]:text-muted",
  "tw:[&_dd]:m-0 tw:[&_dd]:wrap-anywhere tw:[&_code]:text-[.82rem]",
].join(" ");

function Fact({ label, children }: { label: string; children: ComponentChildren }) {
  return (
    <>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </>
  );
}

function Names({ names }: { names: string[] }) {
  if (!names.length) return <span class="tw:text-muted">none</span>;
  return (
    <span class="tw:flex tw:flex-wrap tw:gap-1.5">
      {names.map((name) => (
        <code key={name}>{name}</code>
      ))}
    </span>
  );
}

function logsWords(container: EcsContainer): ComponentChildren {
  if (container.log_group) return <a href={groupLinesPage([container.log_group])}>{container.log_group}</a>;
  return container.log_driver ? `through ${container.log_driver}` : "none kept";
}

function Container({ container }: { container: EcsContainer }) {
  return (
    <section class={`${OV_PANEL} aa-ecs-container`} aria-label={container.name}>
      <div class={OV_PANEL_HEAD}>
        <h2>{container.name}</h2>
        <span>{container.essential ? "the task stops when it does" : "a side container"}</span>
      </div>
      <dl class={FACTS}>
        <Fact label="Image">
          <code>{container.image}</code>
        </Fact>
        {container.size ? <Fact label="Its own limit">{container.size}</Fact> : null}
        <Fact label="Logs">{logsWords(container)}</Fact>
        <Fact label="Health check">{container.has_health_check ? "its own" : "none"}</Fact>
        <Fact label="Ports">{container.ports.join(", ") || "none"}</Fact>
        <Fact label="Environment">
          <Names names={container.env_names} />
        </Fact>
        <Fact label="Secrets">
          <Names names={container.secret_names} />
        </Fact>
      </dl>
    </section>
  );
}

function rollbackWords(page: EcsPage): string {
  if (!page.service.has_circuit_breaker) return "not rolled back";
  return page.service.rolls_back ? "rolled back by itself" : "stopped, not rolled back";
}

function ServiceFacts({ page }: { page: EcsPage }) {
  const { service } = page;
  return (
    <section class={`${OV_PANEL} aa-ecs-service`} aria-label="The service">
      <div class={OV_PANEL_HEAD}>
        <h2>The service</h2>
        <span>{service.created ? `made ${dateWords(service.created)}` : ""}</span>
      </div>
      <dl class={FACTS}>
        <Fact label="Runs on">{[service.launch, service.size, service.arch].filter(Boolean).join(" · ")}</Fact>
        <Fact label="Tasks wanted">{service.is_daemon ? "one per instance" : page.numbers.desired}</Fact>
        <Fact label="A bad deployment is">{rollbackWords(page)}</Fact>
        <Fact label="Load balancer">{service.target_groups ? `${service.target_groups} target group(s)` : "none"}</Fact>
        <Fact label="Subnets">
          <Names names={service.subnets} />
        </Fact>
        <Fact label="Security groups">
          <Names names={service.security_groups} />
        </Fact>
        <Fact label="Public IP">{service.has_public_ip ? "yes" : "no"}</Fact>
        <Fact label="Role its code uses">
          <RoleName role={service.task_role} />
        </Fact>
        <Fact label="Role that starts it">
          <RoleName role={service.execution_role} />
        </Fact>
        <Fact label="ARN">
          <code>{service.arn}</code>
        </Fact>
      </dl>
    </section>
  );
}

export function SettingsTab({ page }: { page: EcsPage }) {
  return (
    <>
      {page.containers.map((container) => (
        <Container key={container.name} container={container} />
      ))}
      <ServiceFacts page={page} />
      <p class={QUIET}>Values of environment variables never leave the server: only their names are shown.</p>
    </>
  );
}
