/** The Runs tab: every run in the window, narrowed to those that failed or worked, or to one cause, by the address. */

import { X } from "lucide-preact";
import { useState } from "preact/hooks";
import type { JobPage } from "../../api/glue";
import { jobPage, RUNS_TAB, runsShown } from "../../lib/glue";
import { Icon } from "../Icon";
import { CHIP, GHOST, QUIET, SEG } from "../look";
import { Nothing } from "../nim/Said";
import { RunList } from "./RunList";

const AT_A_TIME = 100;
const VIEWS = [
  { key: "", label: "All" },
  { key: "failed", label: "Failed" },
  { key: "worked", label: "Worked" },
];

interface Props {
  page: JobPage;
  args: Record<string, string>;
  options: Record<string, string>;
}

export function RunsTab({ page, args, options }: Props) {
  const [most, setMost] = useState(AT_A_TIME);
  const { name } = page.job;
  const show = args.show ?? "";
  const cause = page.causes.find((each) => each.kind === args.cause);
  const runs = runsShown(page.runs, args);
  const countOf = (view: string) => runsShown(page.runs, { show: view }).length;
  return (
    <>
      <div class="tw:flex tw:flex-wrap tw:items-center tw:gap-3">
        <fieldset class={SEG} aria-label="Show">
          {VIEWS.map((view) => (
            <button
              key={view.label}
              type="button"
              class={view.key === show ? "aa-on" : ""}
              aria-pressed={view.key === show}
              onClick={() => {
                location.hash = jobPage(name, RUNS_TAB, { ...options, show: view.key });
              }}
            >
              {`${view.label} ${countOf(view.key).toLocaleString("en-US")}`}
            </button>
          ))}
        </fieldset>
        {cause ? (
          <button
            type="button"
            class={CHIP}
            title="Show every cause"
            onClick={() => {
              location.hash = jobPage(name, RUNS_TAB, { ...options, show });
            }}
          >
            {cause.title}
            <Icon of={X} size={13} />
          </button>
        ) : null}
        {page.is_cut ? (
          <span
            class={QUIET}
          >{`Its newest ${page.runs.length.toLocaleString("en-US")} runs: a shorter window reads them all.`}</span>
        ) : null}
      </div>
      {runs.length ? <RunList job={name} runs={runs.slice(0, most)} label="Runs" /> : null}
      {runs.length ? null : (
        <Nothing>{page.runs.length ? "No run in this view." : "It didn't run in this window."}</Nothing>
      )}
      {runs.length > most ? (
        <button type="button" class={`${GHOST} tw:self-start`} onClick={() => setMost(most + AT_A_TIME)}>
          {`Show ${Math.min(AT_A_TIME, runs.length - most)} more of ${runs.length.toLocaleString("en-US")}`}
        </button>
      ) : null}
    </>
  );
}
