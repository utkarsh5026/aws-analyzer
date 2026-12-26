/** The Settings tab: how to connect to the database, what it runs on, how it's kept safe, and its network and roles. */

import type { ComponentChildren } from "preact";
import type { DatabaseInfo, DatabasePage } from "../../api/rds";
import { dateWords } from "../../lib/ecs";
import { thingPage } from "../../lib/links";
import { groupLinesPage } from "../../lib/logsPage";
import { connectCommand, databasePage } from "../../lib/rds";
import { CodeCard } from "../CodeCard";
import { OV_PANEL, OV_PANEL_HEAD } from "../look";
import { RoleName } from "../RoleName";

const FACTS = [
  "tw:grid tw:grid-cols-[11em_minmax(0,1fr)] tw:gap-x-4 tw:gap-y-2 tw:m-0 tw:text-[.88rem] tw:[&_dt]:text-muted",
  "tw:[&_dd]:m-0 tw:[&_dd]:wrap-anywhere tw:[&_code]:text-[.82rem]",
].join(" ");
const WRAP = "tw:flex tw:flex-wrap tw:gap-x-3 tw:gap-y-1";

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
    <span class={WRAP}>
      {names.map((name) => (
        <code key={name}>{name}</code>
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

function Connecting({ database }: { database: DatabaseInfo }) {
  const command = connectCommand(database);
  return (
    <Panel title="Connecting" note={database.created ? `made ${dateWords(database.created)}` : ""}>
      <Fact label="Address">
        {database.endpoint ? <code>{`${database.endpoint}:${database.port}`}</code> : "none yet"}
      </Fact>
      {database.reader_endpoint ? (
        <Fact label="To only read">
          <code>{`${database.reader_endpoint}:${database.port}`}</code>
        </Fact>
      ) : null}
      {command ? (
        <Fact label="From a terminal">
          <CodeCard code={command} language="shell" />
        </Fact>
      ) : null}
      <Fact label="From the internet">{database.is_public ? "yes, where its security groups allow it" : "no"}</Fact>
      <Fact label="VPC">
        {database.vpc ? <a href={thingPage("vpc", database.vpc) ?? ""}>{database.vpc}</a> : "unknown"}
      </Fact>
      <Fact label="Subnets">
        <Names names={database.subnets} />
      </Fact>
      <Fact label="Security groups">
        <Names names={database.security_groups} />
      </Fact>
    </Panel>
  );
}

function diskWords({ storage, is_aurora: isAurora }: DatabaseInfo): string {
  if (isAurora) return "grows by itself, up to what Aurora allows";
  const speed = storage.iops ? `, ${storage.iops.toLocaleString("en-US")} IOPS` : "";
  const grows = storage.grows_to_gb
    ? `grows by itself up to ${storage.grows_to_gb.toLocaleString("en-US")} GB`
    : "doesn't grow by itself";
  return `${storage.size_gb.toLocaleString("en-US")} GB of ${storage.kind}${speed}; ${grows}`;
}

function OtherCopies({ database }: { database: DatabaseInfo }) {
  return (
    <>
      {database.copy_of ? (
        <Fact label="Copies">
          <a href={databasePage(`instance/${database.copy_of}`)}>{database.copy_of}</a>
        </Fact>
      ) : null}
      {database.copies.length ? (
        <Fact label="Copied by">
          <span class={WRAP}>
            {database.copies.map((name) => (
              <a key={name} href={databasePage(`instance/${name}`)}>
                {name}
              </a>
            ))}
          </span>
        </Fact>
      ) : null}
    </>
  );
}

function RunsOn({ database }: { database: DatabaseInfo }) {
  return (
    <Panel title="What it runs on" note={database.kind === "cluster" ? "Cluster" : "Instance"}>
      <Fact label="Engine">{`${database.engine_title} ${database.version}`}</Fact>
      <Fact label="Size">{database.size}</Fact>
      <Fact label="Disk">{diskWords(database)}</Fact>
      <Fact label="Parameter group">
        <Names names={database.parameter_group ? [database.parameter_group] : []} />
      </Fact>
      <OtherCopies database={database} />
      <Fact label="Roles it can use">
        {database.roles.length ? (
          <span class={WRAP}>
            {database.roles.map((name) => (
              <RoleName key={name} role={name} />
            ))}
          </span>
        ) : (
          "none"
        )}
      </Fact>
      <Fact label="ARN">
        <code>{database.arn}</code>
      </Fact>
    </Panel>
  );
}

function KeptSafe({ database }: { database: DatabaseInfo }) {
  const days = database.backup_days;
  return (
    <Panel title="Keeping it safe">
      <Fact label="Backups">{days ? `every day, kept ${days} day${days === 1 ? "" : "s"}` : "none taken"}</Fact>
      <Fact label="Another zone">{database.is_multi_az ? "yes, it takes over if this one fails" : "no"}</Fact>
      <Fact label="Encrypted on disk">{database.is_encrypted ? "yes" : "no"}</Fact>
      <Fact label="Can be deleted">{database.is_protected ? "not until its protection is turned off" : "yes"}</Fact>
      <Fact label="Updates">{database.maintenance_window ? `${database.maintenance_window} UTC` : "unknown"}</Fact>
      <Fact label="Logs sent to CloudWatch">
        {database.log_groups.length ? (
          <span class={WRAP}>
            {database.log_groups.map((group) => (
              <a key={group} href={groupLinesPage([group])}>
                {group.split("/").at(-1)}
              </a>
            ))}
          </span>
        ) : (
          "none"
        )}
      </Fact>
    </Panel>
  );
}

export function SettingsTab({ page }: { page: DatabasePage }) {
  return (
    <>
      <Connecting database={page.database} />
      <RunsOn database={page.database} />
      <KeptSafe database={page.database} />
    </>
  );
}
