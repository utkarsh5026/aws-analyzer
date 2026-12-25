/**
 * The last lines a run wrote (GET /api/glue/run-log), its errors first and its other streams a click away. The lines
 * that say what went wrong are marked, and the list opens on them.
 */

import { useEffect, useRef, useState } from "preact/hooks";
import type { RunLog } from "../../api/glue";
import { runLogAddress } from "../../lib/glue";
import { groupLinesPage } from "../../lib/logsPage";
import { B_NOTE, OV_ENTER, OV_PANEL, OV_PANEL_HEAD, QUIET, SEG, SHINE } from "../look";
import { SmallTrouble } from "../nim/Said";
import { useRead } from "../useRead";
import { WrittenLines } from "../WrittenLines";

const LINES_ABOVE = 60;

function LogLines({ log }: { log: RunLog }) {
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const box = list.current;
    const telling = box?.querySelector<HTMLElement>(".aa-telling");
    if (box) box.scrollTop = telling ? telling.offsetTop - box.offsetTop - LINES_ABOVE : box.scrollHeight;
  }, [log]);
  return (
    <WrittenLines
      list={list}
      lines={log.lines}
      label="The last lines it wrote"
      box="aa-gl-lines tw:max-h-[28rem] tw:overflow-auto"
    />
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
