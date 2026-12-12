/**
 * "What's running": the processes holding the most memory, each by what it is (a kernel by its notebook's file and
 * kernel, the Jupyter server, this page's own server), what it's doing in words (running a cell for how long, idle,
 * idle long enough to be forgotten), its share of one vCPU, its memory against the machine's, and its PID. Pointing at
 * a kernel's row shows the command that stops it, to copy: the page never stops anything itself.
 */

import type { LiveProcess, MachineNow } from "../../api/sagemaker";
import { humanSize } from "../../lib/progress";
import { cpuWords, processState, stateWords } from "../../lib/thisMachine";
import { OV_PANEL_HEAD } from "../look";

const PERCENT = 100;
const MEMORY_STRETCH = 2.2;

const TABLE = [
  "aa-mx-procs tw:w-full tw:border-collapse tw:text-[.82rem]",
  "tw:[&_th]:text-left tw:[&_th]:font-medium tw:[&_th]:text-[.7rem] tw:[&_th]:uppercase tw:[&_th]:[letter-spacing:.05em]",
  "tw:[&_th]:text-muted tw:[&_th]:pt-0 tw:[&_th]:px-2 tw:[&_th]:pb-2 tw:[&_th]:border-b tw:[&_th]:border-line",
  "tw:[&_td]:py-2.25 tw:[&_td]:px-2 tw:[&_td]:border-b tw:[&_td]:border-line tw:[&_td]:align-middle",
  "tw:[&_tr:last-child_td]:border-b-0 tw:[&_tbody_tr:hover]:bg-paper",
].join(" ");
const KIND = "aa-mx-kind tw:block tw:whitespace-nowrap tw:text-[.74rem] tw:text-muted tw:font-normal tw:font-mono";
const STATE = [
  "aa-mx-state tw:inline-flex tw:items-center tw:gap-1.5 tw:text-[.75rem] tw:text-muted tw:whitespace-nowrap",
  "tw:[&_i]:w-[7px] tw:[&_i]:h-[7px] tw:[&_i]:rounded-full tw:[&_i]:bg-line-2",
  "tw:[&.aa-busy]:text-ink tw:[&.aa-busy_i]:bg-ok",
  "tw:[&.aa-busy_i]:shadow-[0_0_0_3px_color-mix(in_srgb,var(--ok)_20%,transparent)]",
  "tw:[&.aa-stale]:text-warn tw:[&.aa-stale_i]:bg-warn",
].join(" ");
const NUMBER = "tw:text-right tw:whitespace-nowrap tw:[font-variant-numeric:tabular-nums]";
const MEMORY_BAR = [
  "aa-mx-membar tw:flex tw:items-center tw:gap-2 tw:justify-end",
  "tw:[&_b]:font-medium tw:[&_b]:whitespace-nowrap tw:[&_b]:min-w-[58px] tw:[&_b]:text-right tw:[&_b]:[font-variant-numeric:tabular-nums]",
].join(" ");
const KILL = [
  "aa-mx-kill tw:font-mono tw:text-[.72rem] tw:text-muted tw:border tw:border-dashed tw:border-line-2 tw:rounded-md",
  "tw:py-0.5 tw:px-1.5 tw:whitespace-nowrap tw:opacity-0 tw:motion-safe:[transition:opacity_.15s]",
  "tw:[tr:hover_&]:opacity-100 tw:[tr:focus-within_&]:opacity-100",
].join(" ");

function share(part: number, whole: number | null): string {
  return `${whole ? Math.min((part / whole) * PERCENT * MEMORY_STRETCH, PERCENT) : 0}%`;
}

function Row({ process, now, total }: { process: LiveProcess; now: number; total: number | null }) {
  const state = processState(process);
  const words = stateWords(process, now);
  return (
    <tr>
      <td>
        <span class="aa-mx-name tw:font-medium tw:whitespace-nowrap" title={process.command}>
          {process.name}
          {process.kind ? <span class={KIND}>{process.kind}</span> : null}
        </span>
      </td>
      <td>
        {words ? (
          <span class={`${STATE}${state ? ` aa-${state}` : ""}`}>
            {state ? <i /> : null}
            {words}
          </span>
        ) : null}
      </td>
      <td class={NUMBER}>{cpuWords(process.cpu)}</td>
      <td>
        <div class={MEMORY_BAR}>
          <span class="tw:w-16 tw:h-1.5 tw:rounded-[3px] tw:bg-paper-2 tw:overflow-hidden">
            <i
              class="tw:block tw:h-full tw:bg-[color-mix(in_srgb,var(--ink)_45%,transparent)] tw:motion-safe:[transition:width_.8s_ease]"
              style={{ width: share(process.memory, total) }}
            />
          </span>
          <b>{humanSize(process.memory)}</b>
        </div>
      </td>
      <td class="tw:font-mono tw:text-[.75rem] tw:text-muted">{process.pid}</td>
      <td>{process.is_kernel ? <code class={KILL}>{`kill ${process.pid}`}</code> : null}</td>
    </tr>
  );
}

function summary(machine: MachineNow): string {
  const shown = machine.processes.length;
  const kernels = machine.processes.filter((process) => process.is_kernel).length;
  const kernelWords = kernels ? `, ${kernels} of them notebook kernel${kernels === 1 ? "" : "s"}` : "";
  return `by memory · ${shown} process${shown === 1 ? "" : "es"}${kernelWords}`;
}

/** The process table, newest reading first. */
export function Processes({ machine, now }: { machine: MachineNow; now: number }) {
  return (
    <>
      <div class={`${OV_PANEL_HEAD} tw:mb-3!`}>
        <h2>What's running</h2>
        <span>{summary(machine)}</span>
      </div>
      {machine.processes.length ? (
        <table class={TABLE}>
          <thead>
            <tr>
              <th>Process</th>
              <th>State</th>
              <th class="tw:text-right!">CPU</th>
              <th class="tw:text-right!">Memory</th>
              <th>PID</th>
              <th>
                <span class="tw:sr-only">Command to stop it</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {machine.processes.map((process) => (
              <Row key={process.pid} process={process} now={now} total={machine.memory_total} />
            ))}
          </tbody>
        </table>
      ) : (
        <p class="tw:text-muted tw:text-[.85rem] tw:m-0">Its processes couldn't be read.</p>
      )}
      <p class="tw:mt-2.5 tw:mb-0 tw:text-muted tw:text-[.78rem]">
        {machine.sessions_error
          ? `Which notebook each kernel runs couldn't be read: ${machine.sessions_error}`
          : "Point at a kernel for the command that stops it. aws-analyzer never stops anything itself."}
      </p>
    </>
  );
}
