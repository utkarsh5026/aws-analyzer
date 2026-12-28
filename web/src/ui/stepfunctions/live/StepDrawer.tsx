/**
 * The step picked, over the logs: its tries and how their log lines were found, why it failed, and its input and
 * output, which are read when it's opened (they aren't in the live stream). Its function's own Logs tab is a click away.
 */

import { ArrowUpRight, X } from "lucide-preact";
import { useEffect, useRef } from "preact/hooks";
import type { ExecutionView, LiveStep, LiveTry } from "../../../api/stepfunctions";
import { lambdaRunRoute } from "../../../lib/apiTabs";
import { causeWords, retryAt, type Span, spanState } from "../../../lib/liveRun";
import { secondsWords } from "../../../lib/machinePage";
import { Icon } from "../../Icon";
import { GHOST, QUIET } from "../../look";
import { useRead } from "../../useRead";
import { DataBox, PartHead } from "../ExecutionParts";
import { InvokeAgain, WhyNotAgain } from "../InvokeAgain";
import type { Watch } from "./useWatch";

const DRAWER = [
  "aa-lx-drawer tw:absolute tw:inset-y-0 tw:right-0 tw:z-5 tw:flex tw:flex-col tw:gap-4 tw:w-[min(420px,92%)] tw:pt-4",
  "tw:px-4.5 tw:pb-7 tw:overflow-auto tw:border-0 tw:border-l tw:border-solid tw:border-line-2 tw:bg-surface",
  "tw:[box-shadow:-12px_0_34px_rgba(20,32,28,.13)]",
  "tw:motion-safe:[animation:aa-slide-in_.22s_cubic-bezier(.2,.8,.2,1)]",
].join(" ");
const TRY = [
  "aa-lx-try tw:flex tw:gap-3 tw:mt-1 tw:py-1.5 tw:px-2.5 tw:rounded-lg tw:bg-paper tw:text-[.8rem]",
  "tw:[&.aa-bad]:bg-bad-soft tw:[&.aa-bad]:text-bad",
].join(" ");

const FOUND_WORDS: Record<string, string> = {
  request: "Its log lines were found by its request ID.",
  item: "Its log lines were found by what they name, which is what it was given.",
  time: "Its log lines were found by when it started. Step Functions gives the request ID once a try ends, and the match is checked then.",
};

function tryWords(attempt: LiveTry, t: number): string {
  if (attempt.end === null || attempt.end > t) return "running";
  const took = secondsWords(attempt.end - attempt.offset);
  if (attempt.error) return `${attempt.error}, after ${took}`;
  return `${attempt.outcome}, ${took}`;
}

function Tries({ step, t }: { step: LiveStep; t: number }) {
  const begun = step.tries.filter((attempt) => attempt.offset <= t);
  const last = begun.at(-1);
  if (!last) return null;
  const words = step.function ? (FOUND_WORDS[last.matched] ?? "No log lines of it have been found yet.") : "";
  return (
    <div>
      <PartHead title={begun.length > 1 ? `${begun.length} tries` : "1 try"}>
        {step.function ? (
          <a
            class={GHOST}
            href={
              last.request_id
                ? lambdaRunRoute(step.function, last.request_id)
                : `#/lambda_functions/@function/${encodeURIComponent(step.function)}`
            }
          >
            {last.request_id ? "Open in Logs" : "Open the function"}
            <Icon of={ArrowUpRight} size={12} />
          </a>
        ) : null}
      </PartHead>
      {begun.map((attempt) => {
        const isBad = Boolean(attempt.error) && attempt.end !== null && attempt.end <= t;
        return (
          <div key={attempt.number} class={`${TRY} ${isBad ? "aa-bad" : ""}`}>
            <b class="tw:font-semibold tw:whitespace-nowrap">{`Try ${attempt.number}`}</b>
            <span class="tw:whitespace-nowrap">{`+${secondsWords(attempt.offset)}`}</span>
            <span class="tw:min-w-0 tw:[overflow-wrap:anywhere]">{tryWords(attempt, t)}</span>
          </div>
        );
      })}
      {words ? <p class={`${QUIET} tw:mt-2 tw:mb-0`}>{words}</p> : null}
    </div>
  );
}

/** Its input and output, from the same read the Steps tab makes; read afresh once the step has ended. */
function Data({ step, address }: { step: LiveStep; address: string }) {
  const read = useRead<ExecutionView>(`${address}&refresh=true&n=${step.id}-${step.status}`);
  const detail = read.data?.steps.find((each) => each.index === step.index);
  if (read.error) return <p class={QUIET}>{`Its input and output couldn't be read: ${read.error}`}</p>;
  if (!read.data || read.reading) return <p class={QUIET}>Reading its input and output…</p>;
  if (!detail) return <p class={QUIET}>Its input and output aren't among the steps read.</p>;
  return (
    <>
      {detail.again ? (
        <div>
          <InvokeAgain view={read.data} step={detail} />
          <WhyNotAgain step={detail} />
        </div>
      ) : null}
      <DataBox title="Input" text={detail.input} cut={detail.cut} empty="The history kept no input for it." />
      <DataBox
        title="Output"
        text={detail.output}
        cut={detail.cut}
        empty={step.status === "running" ? "Still running." : "No output: it didn't finish with one."}
      />
    </>
  );
}

export function StepDrawer(props: { span: Span; watch: Watch; address: string; onClose: () => void }) {
  const { span, watch, address, onClose } = props;
  const box = useRef<HTMLElement>(null);
  const t = watch.view.value;
  const { step } = span;
  const state = spanState(span, t);
  const next = retryAt(span, t);
  useEffect(() => box.current?.querySelector("button")?.focus({ preventScroll: true }), [step.id]);
  const about = [span.item === null ? "" : `Item ${span.item}, ${step.name}`, step.function || step.calls || step.type];
  return (
    <aside ref={box} class={DRAWER} aria-label={`The step ${step.name}`}>
      <div class="tw:flex tw:items-start tw:gap-2">
        <div class="tw:min-w-0">
          <h3 class="tw:m-0 tw:font-mono tw:text-[.98rem] tw:font-semibold tw:[overflow-wrap:anywhere]">
            {span.title}
          </h3>
          <p class="tw:m-0 tw:text-[.82rem] tw:text-muted">{about.filter(Boolean).join(" · ")}</p>
        </div>
        <button type="button" class={`${GHOST} tw:ml-auto`} aria-label="Close" title="Close (Esc)" onClick={onClose}>
          <Icon of={X} size={13} alone />
        </button>
      </div>
      {next !== null ? (
        <p class="tw:m-0 tw:text-[.82rem] tw:text-warn">{`Tried again in ${secondsWords(Math.max(0, next - t))}.`}</p>
      ) : null}
      {state === "bad" && (step.error || step.cause) ? (
        <div>
          <PartHead title="Why it failed" />
          <p
            class={`tw:m-0 ${TRY} aa-bad tw:[&]:block tw:font-mono tw:[overflow-wrap:anywhere] tw:whitespace-pre-wrap`}
          >
            {[step.error, causeWords(step.cause)].filter(Boolean).join(": ")}
          </p>
        </div>
      ) : null}
      <Tries step={step} t={t} />
      <Data step={step} address={address} />
    </aside>
  );
}
