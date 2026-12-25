/** What the Glue pages share: a bar's colour by how a run went, a run's pill, and a fact of a panel. */

import type { ComponentChildren } from "preact";
import type { JobRun } from "../../api/glue";
import { FL_STATUS, FL_STATUS_DOT } from "../listLook";

/** A run's bar by its tone: worked, failed, still going (hollow) or stopped by someone. */
export const TONE_FILL: Record<string, string> = {
  ok: "tw:bg-[color-mix(in_srgb,var(--ok)_55%,var(--paper-2))]",
  bad: "tw:bg-bad",
  going: "tw:[border:1.5px_solid_var(--accent)]",
  idle: "tw:bg-line-2",
};

export const FACTS = [
  "tw:grid tw:grid-cols-[11em_minmax(0,1fr)] tw:gap-x-4 tw:gap-y-2 tw:m-0 tw:text-[.88rem] tw:[&_dt]:text-muted",
  "tw:[&_dd]:m-0 tw:[&_dd]:wrap-anywhere tw:[&_code]:text-[.82rem]",
].join(" ");

/** The two columns under a page's chart: what to do, and the side at a glance. */
export const COLUMNS = "aa-ov-columns tw:grid tw:grid-cols-[minmax(0,1fr)_320px] tw:gap-5 tw:items-start tw:mt-1";

const PILL_TONES: Record<string, string> = { ok: "ok", bad: "bad", going: "running", idle: "idle" };

export function RunPill({ run }: { run: JobRun }) {
  return (
    <span class={`${FL_STATUS} aa-tone-${PILL_TONES[run.tone] ?? "idle"} tw:justify-self-start`}>
      <span class={FL_STATUS_DOT} aria-hidden="true" />
      {run.label}
    </span>
  );
}

export function Fact({ label, children }: { label: string; children: ComponentChildren }) {
  return (
    <>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </>
  );
}
