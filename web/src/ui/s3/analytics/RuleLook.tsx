/**
 * A lifecycle rule tried out on the folder before it's added: move files after some days to a cheaper class, delete them
 * after more, and see what it would touch today and save (what_if()). The rule is in the address, so a finding can open
 * it filled in and run.
 */

import { Play } from "lucide-preact";
import { useState } from "preact/hooks";
import { classWords } from "../../../lib/ranked";
import { analyticsRoute, RULE_LOOK } from "../../../lib/s3Analytics";
import { Icon } from "../../Icon";
import { RUN } from "../../look";
import type { LookProps } from "./Analytics";
import { CommandReport } from "./CommandLooks";
import { AN_CARD, AN_FORM } from "./look";

const CLASSES = ["STANDARD_IA", "INTELLIGENT_TIERING", "ONEZONE_IA", "GLACIER_IR", "GLACIER", "DEEP_ARCHIVE"];
const FIRST_RULE = { move_after: "30", to: "STANDARD_IA" };

interface Rule {
  moveAfter: string;
  to: string;
  deleteAfter: string;
}

function ruleOptions(rule: Rule): Record<string, string> {
  const moves = rule.moveAfter ? { move_after: rule.moveAfter, to: rule.to } : {};
  return rule.deleteAfter ? { ...moves, delete_after: rule.deleteAfter } : moves;
}

function DaysBox(props: { label: string; value: string; placeholder: string; onChange: (value: string) => void }) {
  return (
    <label>
      {props.label}
      <input
        type="number"
        min="1"
        step="1"
        class="tw:w-36"
        value={props.value}
        placeholder={props.placeholder}
        onInput={(event) => props.onChange(event.currentTarget.value)}
      />
    </label>
  );
}

export function RuleLook({ service, uri, options }: LookProps) {
  const isNew = !options.run;
  const [rule, setRule] = useState<Rule>({
    moveAfter: options.move_after ?? (isNew && !options.delete_after ? FIRST_RULE.move_after : ""),
    to: options.to ?? FIRST_RULE.to,
    deleteAfter: options.delete_after ?? "",
  });
  const asked = ruleOptions(rule);
  const isEmpty = !Object.keys(asked).length;
  const { run, ...shownRule } = options;
  const tryIt = (event: Event) => {
    event.preventDefault();
    if (!isEmpty) location.hash = analyticsRoute(uri, RULE_LOOK, { ...asked, run: "1" });
  };
  return (
    <>
      <section class={AN_CARD}>
        <h2>Try a lifecycle rule before adding it</h2>
        <p>Nothing changes: it works out what the rule would move, delete and save on today's files.</p>
        <form class={AN_FORM} onSubmit={tryIt}>
          <DaysBox
            label="Move after (days)"
            value={rule.moveAfter}
            placeholder="never"
            onChange={(moveAfter) => setRule({ ...rule, moveAfter })}
          />
          <label>
            To
            <select value={rule.to} onChange={(event) => setRule({ ...rule, to: event.currentTarget.value })}>
              {CLASSES.map((name) => (
                <option key={name} value={name}>
                  {classWords(name)}
                </option>
              ))}
            </select>
          </label>
          <DaysBox
            label="Delete after (days)"
            value={rule.deleteAfter}
            placeholder="never"
            onChange={(deleteAfter) => setRule({ ...rule, deleteAfter })}
          />
          <button type="submit" class={RUN} disabled={isEmpty}>
            <Icon of={Play} />
            Try it
          </button>
        </form>
      </section>
      {run ? <CommandReport service={service} name="what_if" formTexts={{ uri, ...shownRule }} /> : null}
    </>
  );
}
