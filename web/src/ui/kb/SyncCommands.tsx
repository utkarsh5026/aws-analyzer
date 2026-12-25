/**
 * The AWS CLI command that syncs each data source that needs it, to copy: a sync changes the index, so the page never
 * starts one.
 */

import type { SyncStep } from "../../api/kb";
import { CopyButton } from "../../blocks/actions";
import { CodeText } from "../Coloured";
import { OV_ENTER, OV_PANEL, OV_PANEL_HEAD } from "../look";

const LINE = [
  "tw:flex tw:flex-wrap tw:items-center tw:gap-2 tw:[&_code]:[flex:1_1_240px] tw:[&_code]:min-w-0 tw:[&_code]:py-1",
  "tw:[&_code]:px-2 tw:[&_code]:rounded-md tw:[&_code]:bg-paper tw:[&_code]:[font:.76rem_var(--mono)]",
  "tw:[&_code]:[overflow-wrap:anywhere]",
].join(" ");

/** The commands, a line per data source; nothing when no data source needs a sync. */
export function SyncCommands({ steps, step = 2 }: { steps: SyncStep[]; step?: number }) {
  if (!steps.length) return null;
  return (
    <section class={`${OV_PANEL} aa-kb-syncs ${OV_ENTER}`} style={{ "--aa-step": step }} aria-label="To sync">
      <div class={OV_PANEL_HEAD}>
        <h2>Sync it</h2>
        <span>copy and run: this page never starts a sync</span>
      </div>
      <ul class="tw:flex tw:flex-col tw:gap-2 tw:m-0 tw:p-0 tw:list-none">
        {steps.map((each) => (
          <li key={each.data_source_id} class={LINE}>
            <span class="aa-kb-sync-name tw:font-semibold tw:text-[.84rem]">{each.data_source}</span>
            <code>
              <CodeText text={each.command} />
            </code>
            <CopyButton text={each.command} />
          </li>
        ))}
      </ul>
    </section>
  );
}
