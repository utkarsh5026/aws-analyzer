/**
 * What a test call got back: its status, body and headers, each try's time when it was sent several times, whether a web
 * page could read the answer; and what it left behind, read from the access log and CloudWatch Logs once they have it
 * (a call's line takes some seconds to arrive): where its time went, and what its Lambda function logged.
 */

import { useEffect, useState } from "preact/hooks";
import type { GatewayRun, TestResult, Traced } from "../../api/apiChecks";
import { api } from "../../api/client";
import { JsonTree } from "../../blocks/JsonTree";
import { checksAddress, jsonBody } from "../../lib/apiChecks";
import { msWords } from "../../lib/apiPage";
import { lambdaRunRoute } from "../../lib/apiTabs";
import { B_FOLD, B_PRE, GHOST, OV_ENTER, QUIET } from "../look";
import { WrittenLines } from "../WrittenLines";
import { CallTrip } from "./CallTrip";
import { NimNote } from "./NimNote";
import { MONO, PANEL, PANEL_HEAD, StatusPill } from "./TabParts";

const TRACE_EVERY_MS = 3000;
const TRACE_TRIES = 15;
const PERCENT = 100;
const FAILED = 400;

function Tries({ result }: { result: TestResult }) {
  if (result.times.length < 2) return null;
  const longest = Math.max(...result.times, 1);
  return (
    <div class="tw:mb-3">
      <p class="tw:mt-0 tw:mb-2 tw:text-[.88rem]">{result.times_say}</p>
      <ol class="tw:m-0 tw:p-0 tw:list-none tw:grid tw:gap-1">
        {result.times.map((ms, index) => {
          const status = result.statuses[index] ?? null;
          const isBad = status === null || status >= FAILED;
          return (
            <li key={index} class="tw:grid tw:grid-cols-[52px_minmax(0,1fr)_64px] tw:gap-2.5 tw:items-center">
              <StatusPill status={status} />
              <i
                class={`tw:h-2 tw:rounded-full ${isBad ? "tw:bg-bad" : "tw:bg-accent"}`}
                style={{ width: `${Math.max(1, (ms / longest) * PERCENT)}%` }}
              />
              <span class={`${MONO} tw:text-right tw:text-muted`}>{msWords(ms)}</span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function BodyText({ body }: { body: string }) {
  if (!body) return <p class={`${QUIET} tw:m-0`}>The answer had no body.</p>;
  const value = jsonBody(body);
  if (value) return <JsonTree value={value} />;
  return <pre class={`${B_PRE} tw:max-h-80 tw:overflow-auto`}>{body}</pre>;
}

function Readable({ result }: { result: TestResult }) {
  if (result.is_readable === null) return null;
  return result.is_readable ? (
    <NimNote mood="cheering">A web page at that address can read this answer: its CORS header is there.</NimNote>
  ) : (
    <NimNote mood="worried">
      A browser would hide this answer from the page: it came back without an Access-Control-Allow-Origin header that
      lets that address in. The Check-up tab says where to add it.
    </NimNote>
  );
}

export function TestAnswer({ result }: { result: TestResult }) {
  return (
    <section class={`${PANEL} aa-test-answer ${OV_ENTER}`} aria-label="What came back">
      <div class={PANEL_HEAD}>
        <h2 class="tw:flex tw:items-center tw:gap-2">
          What came back <StatusPill status={result.status} />
        </h2>
        <span>{`${msWords(result.took_ms)} from here and back`}</span>
      </div>
      <p class={`${MONO} tw:mt-0 tw:mb-3 tw:text-muted tw:wrap-anywhere`}>{result.url}</p>
      <Tries result={result} />
      {result.status === null ? null : <BodyText body={result.body} />}
      {result.size > result.body.length ? <p class={QUIET}>The start of a longer answer.</p> : null}
      <Readable result={result} />
      {result.headers.length ? (
        <details class={`${B_FOLD} tw:mt-3`}>
          <summary>{`Its ${result.headers.length} headers`}</summary>
          <dl class={`${MONO} tw:grid tw:grid-cols-[auto_minmax(0,1fr)] tw:gap-x-4 tw:gap-y-1 tw:mt-2 tw:mb-0`}>
            {result.headers.map(([name, value]) => (
              <>
                <dt class="tw:text-muted">{name}</dt>
                <dd class="tw:m-0 tw:wrap-anywhere">{value}</dd>
              </>
            ))}
          </dl>
        </details>
      ) : null}
    </section>
  );
}

/** Asks for what the call left in the logs every few seconds until it's whole, for at most TRACE_TRIES looks. */
function useTrace(name: string, stage: string, request: string): { traced: Traced | null; gaveUp: boolean } {
  const [traced, setTraced] = useState<Traced | null>(null);
  const [tries, setTries] = useState(0);
  const isWhole = Boolean(traced?.call && (!traced.call.lambda_request || traced.run?.lines.length));
  useEffect(() => {
    if (isWhole || tries >= TRACE_TRIES) return;
    let isCurrent = true;
    const look = async () => {
      try {
        const seen = await api<Traced>(checksAddress("trace", name, { request, stage }));
        if (isCurrent) setTraced(seen);
      } catch {
        if (isCurrent) setTries(TRACE_TRIES);
        return;
      }
      if (isCurrent) setTries(tries + 1);
    };
    const wait = window.setTimeout(look, tries ? TRACE_EVERY_MS : 0);
    return () => {
      isCurrent = false;
      window.clearTimeout(wait);
    };
  }, [tries, isWhole, name, stage, request]);
  return { traced, gaveUp: !isWhole && tries >= TRACE_TRIES };
}

function RunLogged({ run }: { run: GatewayRun }) {
  const lines = run.lines.map((line) => ({ at: line.time, text: line.text, level: line.is_error ? "error" : "" }));
  return (
    <>
      <div class={`${PANEL_HEAD} tw:mt-4`}>
        <h2>{`What ${run.function} logged for this call`}</h2>
        {run.request_id ? (
          <a class={GHOST} href={lambdaRunRoute(run.function, run.request_id)}>
            Open the run
          </a>
        ) : null}
      </div>
      {lines.length ? <WrittenLines lines={lines} label="The run's lines" box="aa-test-run" /> : null}
      {run.note ? <p class={QUIET}>{run.note}</p> : null}
    </>
  );
}

export function TestTrace({ name, stage, result }: { name: string; stage: string; result: TestResult }) {
  const { traced, gaveUp } = useTrace(name, stage, result.request_id);
  return (
    <section class={`${PANEL} aa-test-trace ${OV_ENTER}`} aria-label="What it left in the logs">
      <div class={PANEL_HEAD}>
        <h2>Where its time went</h2>
        <span>{`request ${result.request_id}`}</span>
      </div>
      {traced?.call ? <CallTrip call={traced.call} /> : null}
      {traced?.run ? <RunLogged run={traced.run} /> : null}
      {gaveUp ? (
        <NimNote mood="puzzled">
          The log hasn't got all of this call yet. The Calls tab finds it by its request ID a little later.
        </NimNote>
      ) : null}
      {!traced?.call && !gaveUp ? (
        <NimNote mood="waiting">I'm waiting for this call's line to reach the log. It takes a few seconds.</NimNote>
      ) : null}
    </section>
  );
}
