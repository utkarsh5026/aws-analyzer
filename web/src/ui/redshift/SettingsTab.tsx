/** The Settings tab: how to connect to the warehouse, how it's kept safe, and its network and roles. */

import type { ComponentChildren } from "preact";
import type { WarehouseInfo, WarehousePage } from "../../api/redshift";
import { dateWords, momentWords } from "../../lib/ecs";
import { thingPage } from "../../lib/links";
import { groupLinesPage } from "../../lib/logsPage";
import { isServerless, kindWords, limitWords } from "../../lib/redshift";
import { CodeCard } from "../CodeCard";
import { OV_PANEL, OV_PANEL_HEAD } from "../look";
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

function Roles({ names }: { names: string[] }) {
  if (!names.length) return <>none</>;
  return (
    <span class="tw:flex tw:flex-wrap tw:gap-x-3 tw:gap-y-1">
      {names.map((name) => (
        <RoleName key={name} role={name} />
      ))}
    </span>
  );
}

function Panel({ title, note = "", children }: { title: string; note?: string; children: ComponentChildren }) {
  return (
    <section class={OV_PANEL} aria-label={title}>
      <div class={OV_PANEL_HEAD}>
        <h2>{title}</h2>
        <span>{note}</span>
      </div>
      <dl class={FACTS}>{children}</dl>
    </section>
  );
}

function Connecting({ warehouse }: { warehouse: WarehouseInfo }) {
  const address = warehouse.endpoint && `${warehouse.endpoint}:${warehouse.port}/${warehouse.database || "dev"}`;
  return (
    <Panel title="Connecting" note={warehouse.created ? `made ${dateWords(warehouse.created)}` : ""}>
      <Fact label="JDBC address">
        {address ? <CodeCard code={`jdbc:redshift://${address}`} language="" /> : "none yet"}
      </Fact>
      <Fact label="Database">{warehouse.database || "unknown"}</Fact>
      <Fact label="From the internet">{warehouse.is_public ? "yes, where its security groups allow it" : "no"}</Fact>
      <Fact label="VPC">
        {warehouse.vpc ? <a href={thingPage("vpc", warehouse.vpc) ?? ""}>{warehouse.vpc}</a> : "none"}
      </Fact>
      <Fact label="Subnets">
        <Names names={warehouse.subnets} />
      </Fact>
      <Fact label="Security groups">
        <Names names={warehouse.security_groups} />
      </Fact>
    </Panel>
  );
}

function AuditLog({ warehouse }: { warehouse: WarehouseInfo }) {
  const { log_exports: exports } = warehouse;
  if (exports === null) return <>couldn't be read</>;
  if (!exports.length) return <>none kept</>;
  if (exports[0] === "S3") return <>in an S3 bucket</>;
  const folder = isServerless(warehouse.ref) ? "/aws/redshift" : "/aws/redshift/cluster";
  const owner = isServerless(warehouse.ref) ? warehouse.namespace : warehouse.name;
  return (
    <span class="tw:flex tw:flex-wrap tw:gap-3">
      {exports.map((name) => (
        <a key={name} href={groupLinesPage([`${folder}/${owner}/${name}`])}>
          {name}
        </a>
      ))}
    </span>
  );
}

function snapshotWords(days: number | null): string {
  if (days === null) return "recovery points, kept 24 hours";
  if (days === 0) return "none taken";
  return `taken by itself, kept ${days} day${days === 1 ? "" : "s"}`;
}

function Keeping({ warehouse }: { warehouse: WarehouseInfo }) {
  return (
    <Panel title="Keeping it safe">
      <Fact label="Encrypted on disk">{warehouse.is_encrypted ? "yes" : "no"}</Fact>
      <Fact label="Snapshots">{snapshotWords(warehouse.snapshot_days)}</Fact>
      <Fact label="Audit log">
        <AuditLog warehouse={warehouse} />
      </Fact>
      {warehouse.next_maintenance ? (
        <Fact label="Next maintenance">{momentWords(warehouse.next_maintenance)}</Fact>
      ) : null}
    </Panel>
  );
}

function Limits({ warehouse }: { warehouse: WarehouseInfo }) {
  if (!warehouse.limits.length) return <>none</>;
  return (
    <ul class="tw:m-0 tw:p-0 tw:list-none">
      {warehouse.limits.map((limit) => (
        <li key={limit.id}>{limitWords(limit)}</li>
      ))}
    </ul>
  );
}

function Size({ warehouse }: { warehouse: WarehouseInfo }) {
  const onServerless = isServerless(warehouse.ref);
  return (
    <Panel title="What it is" note={kindWords(warehouse.ref)}>
      <Fact label={onServerless ? "Starts from" : "Nodes"}>{warehouse.size || "unknown"}</Fact>
      {onServerless ? (
        <>
          <Fact label="Grows to">
            {(warehouse.max_rpus ?? 0) > 0 ? `${warehouse.max_rpus} RPUs` : "no ceiling set"}
          </Fact>
          <Fact label="Usage limits">
            <Limits warehouse={warehouse} />
          </Fact>
          <Fact label="Its data is in">
            <code>{warehouse.namespace}</code>
          </Fact>
        </>
      ) : (
        <Fact label="Zones">{warehouse.is_multi_az ? "two, each with all its nodes" : "one"}</Fact>
      )}
      <Fact label="Version">{warehouse.version || "unknown"}</Fact>
      <Fact label="Roles it can use">
        <Roles names={warehouse.roles} />
      </Fact>
      <Fact label="ARN">
        <code>{warehouse.arn}</code>
      </Fact>
    </Panel>
  );
}

export function SettingsTab({ page }: { page: WarehousePage }) {
  return (
    <>
      <Connecting warehouse={page.warehouse} />
      <Size warehouse={page.warehouse} />
      <Keeping warehouse={page.warehouse} />
    </>
  );
}
