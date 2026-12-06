/**
 * What AWS suggests, on the Cost tab above the memory what-if: AWS Compute Optimizer's size for the function's memory
 * and what it saves a month (GET /api/lambda_functions/functions/<name>/suggestion, worked out by
 * lambda_functions/analysis/suggestions.py), with a button that sets the what-if to that size, so its own runs can
 * check the suggestion. When there's none it says why: the memory is right, too few calls yet, or Compute Optimizer
 * isn't turned on (with the command that turns it on).
 */

import { Sparkle } from "lucide-preact";
import type { SuggestionPage } from "../../api/function";
import { Prose } from "../../blocks/actions";
import { LAMBDA } from "../../lib/pages";
import { Icon } from "../Icon";
import { GHOST } from "../look";
import { useRead } from "../useRead";

const CARD = [
  "aa-cost-aws tw:flex tw:flex-wrap tw:items-center tw:gap-[8px_16px] tw:mb-3 tw:py-2.5 tw:px-3.5 tw:border",
  "tw:border-line tw:rounded-[10px] tw:bg-paper tw:text-[.86rem]",
  "tw:[&.aa-tone-ok]:border-[color-mix(in_srgb,var(--ok)_45%,var(--line))]",
  "tw:[&.aa-tone-warn]:border-warn-ring",
].join(" ");
const WORDS = "tw:flex-1 tw:min-w-[260px] tw:m-0 tw:leading-normal";
const MARK = "tw:shrink-0 tw:text-muted tw:[.aa-tone-ok_&]:text-ok tw:[.aa-tone-warn_&]:text-warn";

interface Props {
  name: string;
  /** The memory it has now (MB). */
  current: number;
  /** The size the what-if was set to from the address (memory=), '' when none. */
  asked: string;
  onUse: (memory: number) => void;
}

/** AWS's suggestion for `name`'s memory, and a button that sets the what-if to it. */
export function CostSuggestion({ name, current, asked, onUse }: Props) {
  const read = useRead<SuggestionPage>(`api/${LAMBDA}/functions/${encodeURIComponent(name)}/suggestion`);
  const page = read.data;
  if (!page) return null;
  const words = page.words;
  if (!words) {
    return (
      <section class={CARD} aria-label="What AWS suggests">
        <span class={MARK}>
          <Icon of={Sparkle} />
        </span>
        <span class={`${WORDS} tw:text-muted`}>
          <Prose parts={page.note_parts} shortCli />
        </span>
      </section>
    );
  }
  const size = words.size;
  const canTry = size !== null && size !== current && String(size) !== asked;
  return (
    <section class={`${CARD}${words.tone ? ` aa-tone-${words.tone}` : ""}`} aria-label="What AWS suggests">
      <span class={MARK}>
        <Icon of={Sparkle} />
      </span>
      <p class={WORDS}>
        <b>{words.headline}.</b> <span class="tw:text-muted">{words.detail}</span>
      </p>
      {canTry ? (
        <button type="button" class={GHOST} onClick={() => onUse(size)}>
          {`Set the what-if to ${size.toLocaleString("en-US")} MB`}
        </button>
      ) : null}
    </section>
  );
}
