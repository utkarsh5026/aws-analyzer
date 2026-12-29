/**
 * A traceback read from its end: the error first, then its frames, the last one of the program's own code marked, since
 * that's where to look, and library frames quieter.
 */

import { traceStory } from "../../lib/payload/words";

const OWN_ROOT = /^\/(var\/task|opt\/python|app|home\/[^/]+)\//;

export function Trace({ text }: { text: string }) {
  const { error, message, frames, stoppedAt } = traceStory(text);
  return (
    <div class="aa-pl-trace">
      <p class="tw:m-0 tw:mb-3 tw:text-[.95rem] tw:whitespace-pre-wrap tw:[overflow-wrap:anywhere]">
        <strong class="tw:block tw:font-mono tw:text-[.88rem] tw:font-semibold tw:text-bad">{error}</strong>
        {message}
      </p>
      <ol class="tw:m-0 tw:p-0 tw:list-none tw:font-mono tw:text-[.82rem]">
        {frames.map((frame, at) => (
          <li
            key={at}
            class={[
              "tw:py-2 tw:px-2.5 tw:border-t tw:border-line",
              at === stoppedAt ? "tw:bg-bad-soft" : "",
              frame.isLibrary ? "tw:text-muted" : "",
            ].join(" ")}
          >
            <div class="tw:flex tw:gap-2.5">
              <strong class="tw:font-semibold">{frame.name}</strong>
              <span class="tw:text-muted tw:min-w-0 tw:[overflow-wrap:anywhere]">
                {`${frame.file.replace(OWN_ROOT, "")}:${frame.line}`}
              </span>
              <span class="tw:ml-auto tw:font-sans tw:text-[.8rem] tw:whitespace-nowrap">
                {at === stoppedAt ? <span class="tw:text-bad">where your code stopped</span> : null}
                {frame.isLibrary ? "library" : null}
              </span>
            </div>
            <code class="tw:[font:inherit] tw:[overflow-wrap:anywhere]">{frame.code}</code>
          </li>
        ))}
      </ol>
    </div>
  );
}
