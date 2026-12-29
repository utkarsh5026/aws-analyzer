/**
 * A box to paste a payload in and read it as an item's would be, for one that came from a log or a message. It's read in
 * the page and sent nowhere.
 */

import { useRef, useState } from "preact/hooks";
import { readPayload } from "../../lib/payload/detect";
import type { Payload } from "../../lib/payload/types";
import { GHOST, QUIET, RUN } from "../look";
import { PayloadBox } from "./PayloadBox";

const BOX = [
  "tw:w-full tw:min-h-28 tw:box-border tw:py-2.5 tw:px-3 tw:border tw:border-line-2 tw:rounded-lg tw:bg-surface",
  "tw:text-ink tw:font-mono tw:text-[.8rem] tw:leading-[1.6] tw:resize-y",
  "tw:focus-visible:[outline:2px_solid_var(--focus)] tw:focus-visible:[outline-offset:1px]",
].join(" ");

export function TryPayload({ onClose }: { onClose: () => void }) {
  const [typed, setTyped] = useState("");
  const [read, setRead] = useState<{ payload: Payload; text: string } | null>(null);
  const asked = useRef(0);
  const readIt = async (event: Event) => {
    event.preventDefault();
    const now = ++asked.current;
    const payload = await readPayload(typed, "text");
    if (now === asked.current) setRead({ payload, text: typed });
  };
  return (
    <section
      class="aa-pl-try tw:flex tw:flex-col tw:gap-2.5 tw:py-3 tw:border-y tw:border-line"
      aria-label="Your own payload"
    >
      <form class="tw:flex tw:flex-col tw:gap-2.5" onSubmit={readIt}>
        <textarea
          class={BOX}
          aria-label="The payload to read"
          placeholder="Paste JSON, XML, YAML, CSV, a token, base64 or a traceback"
          value={typed}
          onInput={(event) => setTyped(event.currentTarget.value)}
        />
        <div class="tw:flex tw:items-center tw:gap-2.5">
          <button type="submit" class={RUN} disabled={!typed.trim()}>
            Read it
          </button>
          <button type="button" class={GHOST} onClick={onClose}>
            Close
          </button>
          <span class={QUIET}>It's read in this page and sent nowhere.</span>
        </div>
      </form>
      {read ? <PayloadBox payload={read.payload} stored={() => read.text} remembersAs="pasted" /> : null}
    </section>
  );
}
