/**
 * The last lines a run wrote (GET /api/glue/run-log), its errors first and its other streams a click away. The lines
 * that say what went wrong are marked, and the list opens on them.
 */

import { useEffect, useRef, useState } from "preact/hooks";
import type { RunLog } from "../../api/glue";
import { clockTime } from "../../lib/ecs";
import { runLogAddress } from "../../lib/glue";
import { groupLinesPage } from "../../lib/logsPage";
import { B_NOTE, OV_ENTER, OV_PANEL, OV_PANEL_HEAD, QUIET, SEG, SHINE } from "../look";
import { SmallTrouble } from "../nim/Said";
import { useRead } from "../useRead";

const LINES = [
  "aa-gl-lines tw:m-0 tw:p-0 tw:list-none tw:font-mono tw:text-[.78rem] tw:leading-[1.65] tw:bg-paper tw:border",
  "tw:border-line tw:rounded-lg tw:py-2.5 tw:max-h-[28rem] tw:overflow-auto tw:[font-variant-ligatures:none]",
].join(" ");
const LINE = "tw:grid tw:grid-cols-[6em_minmax(0,1fr)] tw:gap-3 tw:px-3.5";
const TELLING = "aa-telling tw:bg-bad-soft tw:[box-shadow:inset_3px_0_0_var(--bad)]";
const LINES_ABOVE = 60;

function LogLines({ log }: { log: RunLog }) {
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const box = list.current;
    const telling = box?.querySelector<HTMLElement>(".aa-telling");
    if (box) box.scrollTop = telling ? telling.offsetTop - box.offsetTop - LINES_ABOVE : box.scrollHeight;
  }, [log]);
  return (
    <ol ref={list} class={LINES} aria-label="The last lines it wrote">
      {log.lines.map((line, index) => (
        <li key={index} class={`${LINE}${line.is_telling ? ` ${TELLING}` : ""}`}>
          <time class="tw:text-muted" dateTime={line.at}>
            {clockTime(line.at)}
          </time>
          <span class="tw:whitespace-pre-wrap tw:wrap-anywhere">{line.text}</span>
        </li>
      ))}
    </ol>
  );
}

export function RunLogPanel({ job, run }: { job: string; run: string }) {
  const [stream, setStream] = useState("");
  const read = useRead<RunLog>(runLogAddress(job, run, stream));
  const [streams, setStreams] = useState<RunLog["streams"]>([]);
  const log = read.data;
  useEffect(() => {
    if (log) setStreams(log.streams);
  }, [log]);
  const picked = stream || log?.picked || "";
  return (
    <section class={`${OV_PANEL} aa-gl-log ${OV_ENTER}`} style={{ "--aa-step": 3 }} aria-label="Log">
      <div class={OV_PANEL_HEAD}>
        <h2>What it wrote last</h2>
        {log?.group ? <a href={groupLinesPage([log.group])}>{`All of ${log.group}`}</a> : null}
      </div>
      {streams.length > 1 ? (
        <fieldset class={`${SEG} tw:mt-1 tw:mb-2.5`} aria-label="Log stream">
          {streams.map((each) => (
            <button
              key={each.key}
              type="button"
              class={each.key === picked ? "aa-on" : ""}
              aria-pressed={each.key === picked}
              title={`${each.group} · ${each.name}`}
              onClick={() => setStream(each.key)}
            >
              {each.label}
            </button>
          ))}
        </fieldset>
      ) : null}
      {read.reading && !log ? <p class={`${QUIET} ${SHINE}`}>Reading its lines…</p> : null}
      {read.error ? <SmallTrouble class={B_NOTE}>{read.error}</SmallTrouble> : null}
      {log?.missing ? <p class={`${B_NOTE} aa-b-info`}>{log.missing}</p> : null}
      {log?.lines.length ? <LogLines log={log} /> : null}
    </section>
  );
}
