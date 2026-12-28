/** Under a suggested change drawn in the code: that nothing was applied, what it does, and how to copy it or hide it. */

import type { CodeChange } from "../../../api/agent";
import { CopyButton } from "../../../blocks/actions";
import { changeReplaces } from "../../../lib/codeAsk";
import { GHOST } from "../../look";

const BAR = [
  "aa-change-bar tw:flex tw:flex-wrap tw:items-center tw:gap-2 tw:max-w-[720px] tw:py-2 tw:pr-2.5 tw:pl-3.5",
  "tw:border tw:border-line-2 tw:rounded-[13px] tw:bg-paper tw:[box-shadow:0_8px_26px_rgb(0_0_0_/_8%)]",
].join(" ");

function endsSentence(text: string): string {
  return /[.!?]$/.test(text) ? text : `${text}.`;
}

export function ChangeBar({ change, fits, onHide }: { change: CodeChange; fits: boolean; onHide: () => void }) {
  const why = change.why ? ` ${endsSentence(change.why)}` : "";
  return (
    <section class={BAR} aria-label="A suggested change">
      <span class="tw:flex-[1_1_260px]">
        <strong>Suggested, not applied.</strong>
        {why}{" "}
        <span class="tw:text-muted">
          {fits
            ? `It goes in place of ${changeReplaces(change)}.`
            : `It doesn't fit the file as it is now, so it isn't drawn in it: the lines it replaces have changed.`}
        </span>
      </span>
      {fits && change.new.length ? <CopyButton text={change.new.join("\n")} label="Copy the change" /> : null}
      <button type="button" class={GHOST} onClick={onHide}>
        Hide
      </button>
    </section>
  );
}
