/** The folder beside another one: what's only in one of them, and what differs (compare()). */

import { GitCompareArrows } from "lucide-preact";
import { useState } from "preact/hooks";
import { analyticsRoute, COMPARE_LOOK } from "../../../lib/s3Analytics";
import { Icon } from "../../Icon";
import { RUN } from "../../look";
import type { LookProps } from "./Analytics";
import { CommandReport } from "./CommandLooks";
import { AN_CARD, AN_FORM } from "./look";

export function CompareLook({ service, uri, options }: LookProps) {
  const [other, setOther] = useState(options.other ?? "");
  const wanted = other.trim();
  const compare = (event: Event) => {
    event.preventDefault();
    if (wanted) location.hash = analyticsRoute(uri, COMPARE_LOOK, { other: wanted, run: "1" });
  };
  return (
    <>
      <section class={AN_CARD}>
        <h2>Compare it with another folder</h2>
        <p>
          Files are matched by their path below each folder, then by size and checksum: a copy that's complete, a backup
          that's behind.
        </p>
        <form class={AN_FORM} onSubmit={compare}>
          <label class="tw:flex-1 tw:min-w-[280px]">
            The other folder
            <input
              type="text"
              class="tw:font-mono"
              value={other}
              spellcheck={false}
              placeholder="s3://bucket/folder/"
              onInput={(event) => setOther(event.currentTarget.value)}
            />
          </label>
          <button type="submit" class={RUN} disabled={!wanted}>
            <Icon of={GitCompareArrows} />
            Compare
          </button>
        </form>
      </section>
      {options.run && options.other ? (
        <CommandReport service={service} name="compare" formTexts={{ uri_a: uri, uri_b: options.other }} />
      ) : null}
    </>
  );
}
