/**
 * The Settings tab: the job's script, workers, timeout, retries and role, then Glue's own arguments with their values
 * and the user's by name, never a value.
 */

import type { JobPage } from "../../api/glue";
import { dateWords } from "../../lib/ecs";
import { filePage } from "../../lib/filePage";
import { timeoutWords } from "../../lib/glue";
import { OV_PANEL, OV_PANEL_HEAD, QUIET } from "../look";
import { RoleName } from "../RoleName";
import { FACTS, Fact } from "./parts";

function JobFacts({ page }: { page: JobPage }) {
  const { job } = page;
  return (
    <section class={`${OV_PANEL} aa-gl-job`} aria-label="The job">
      <div class={OV_PANEL_HEAD}>
        <h2>The job</h2>
        <span>{job.changed ? `last saved ${dateWords(job.changed)}` : ""}</span>
      </div>
      <dl class={FACTS}>
        {job.description ? <Fact label="What it's for">{job.description}</Fact> : null}
        <Fact label="Runs">
          {[job.kind, job.version, job.python && `Python ${job.python}`].filter(Boolean).join(" · ")}
        </Fact>
        <Fact label="Script">
          {job.script.startsWith("s3://") ? <a href={filePage(job.script)}>{job.script}</a> : job.script || "none"}
        </Fact>
        <Fact label="Workers">{`${job.size}${job.is_flex ? ", on spare machines (Flex)" : ""}`}</Fact>
        <Fact label="Stopped after">
          {job.timeout ? `${timeoutWords(job.timeout)}${job.has_timeout ? "" : " (Glue's default)"}` : "no limit"}
        </Fact>
        <Fact label="Retries">{job.max_retries || "none"}</Fact>
        <Fact label="Runs at once">{job.most_at_once}</Fact>
        <Fact label="Role">
          <RoleName role={job.role} />
        </Fact>
        <Fact label="Connections">{job.connections.join(", ") || "none"}</Fact>
        <Fact label="Encryption">{job.security_configuration || "no security configuration"}</Fact>
        <Fact label="Made">{job.created ? dateWords(job.created) : "—"}</Fact>
      </dl>
    </section>
  );
}

function Arguments({ page }: { page: JobPage }) {
  const { settings, argument_names: names } = page.job;
  return (
    <section class={`${OV_PANEL} aa-gl-arguments`} aria-label="Arguments">
      <div class={OV_PANEL_HEAD}>
        <h2>Arguments</h2>
        <span>{names.length ? "yours by name only" : ""}</span>
      </div>
      <dl class={FACTS}>
        {Object.entries(settings).map(([name, value]) => (
          <Fact key={name} label={name}>
            <code>{value || "on"}</code>
          </Fact>
        ))}
        {names.map((name) => (
          <Fact key={name} label={name}>
            <span class="tw:text-muted">not shown</span>
          </Fact>
        ))}
      </dl>
      {names.length || Object.keys(settings).length ? null : <p class={QUIET}>It takes none.</p>}
    </section>
  );
}

export function SettingsTab({ page }: { page: JobPage }) {
  return (
    <>
      <JobFacts page={page} />
      <Arguments page={page} />
      <p class={QUIET}>The values of your own arguments never leave the server, since they can hold passwords.</p>
    </>
  );
}
