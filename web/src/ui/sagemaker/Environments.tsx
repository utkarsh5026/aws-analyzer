/**
 * SageMaker's Environments tab: each kernel in Jupyter's menu joined to the Python environment it starts, on the disk
 * that's kept or the one that's reset, so what goes when the notebook stops is seen before it goes; kernels that fail
 * to start joined to what isn't there; and the fixes, each to run in a cell or a terminal.
 */

import type { ComponentChildren } from "preact";
import type { EnvFix, EnvPair, EnvsPage } from "../../api/sagemaker";
import { changedAgo } from "../../lib/ago";
import { Command } from "../apigateway/TabParts";
import { B_NOTE, OV_ENTER, QUIET } from "../look";
import { VerdictPanel } from "../overview/Parts";
import { Boxed, Figure, Notes, Panel, STACK, Strip, TWO } from "./parts";

const ZONE = [
  "aa-sm-zone tw:rounded-xl tw:border tw:border-line tw:bg-surface tw:py-3.5 tw:px-4.5",
  "tw:[&.aa-reset]:border-dashed tw:[&.aa-reset]:border-line-2 tw:[&.aa-reset]:bg-paper",
].join(" ");
const PAIR = "aa-sm-pair tw:grid tw:grid-cols-[minmax(0,1fr)_56px_minmax(0,1.15fr)] tw:items-center tw:mt-2.5";
const NODE = [
  "aa-sm-node tw:min-w-0 tw:py-2 tw:px-3 tw:rounded-lg tw:border tw:border-line-2 tw:bg-surface tw:text-[.84rem]",
  "tw:[&_b]:block tw:[&_b]:font-semibold tw:[&_b]:[overflow-wrap:anywhere] tw:[&_small]:text-[.76rem]",
  "tw:[&_small]:text-muted tw:[&.aa-bad]:border-bad tw:[&.aa-bad]:bg-bad-soft tw:[&.aa-bad_small]:text-bad",
  "tw:[&.aa-warn]:border-warn-ring tw:[&.aa-warn]:bg-warn-soft tw:[&.aa-none]:border-dashed",
  "tw:[&.aa-none]:bg-transparent tw:[&.aa-none]:text-muted",
].join(" ");

function Wire({ tone }: { tone: "" | "aa-bad" | "aa-none" }) {
  if (tone === "aa-none") return <span />;
  const colour = tone ? "var(--bad)" : "var(--accent)";
  return (
    <svg class="tw:block tw:w-full" height="8" viewBox="0 0 56 8" preserveAspectRatio="none" aria-hidden="true">
      <line x1="0" x2="56" y1="4" y2="4" stroke={colour} stroke-width="2" stroke-dasharray={tone ? "5 5" : undefined} />
    </svg>
  );
}

function Node({ look = "", children }: { look?: string; children: ComponentChildren }) {
  return <div class={`${NODE} ${look}`}>{children}</div>;
}

function KernelNode({ pair }: { pair: EnvPair }) {
  if (!pair.kernel) return <Node look="aa-none">not in Jupyter's menu</Node>;
  return (
    <Node look={pair.kernel.is_broken ? "aa-bad" : ""}>
      <b>{pair.kernel.display}</b>
      <small>{pair.kernel.is_broken ? "fails to start" : "kernel"}</small>
    </Node>
  );
}

function envWords(env: NonNullable<EnvPair["env"]>): string {
  const made = env.made ? `made ${changedAgo(env.made)}` : "";
  const fate = env.is_lost ? "it will be lost" : "";
  return [`Python ${env.python}`, env.kind, made, fate, env.is_this ? "runs this page" : ""]
    .filter(Boolean)
    .join(" · ");
}

function EnvNode({ pair }: { pair: EnvPair }) {
  if (!pair.env) {
    return (
      <Node look="aa-none">
        <b class="tw:font-mono">{pair.missing || "nothing"}</b>
        <small>isn't there any more</small>
      </Node>
    );
  }
  return (
    <div title={pair.env.path}>
      <Node look={pair.env.is_lost ? "aa-warn" : ""}>
        <b class="tw:font-mono">{pair.env.name}</b>
        <small>{envWords(pair.env)}</small>
      </Node>
    </div>
  );
}

function wireTone(pair: EnvPair): "" | "aa-bad" | "aa-none" {
  if (!pair.kernel) return "aa-none";
  return pair.kernel.is_broken ? "aa-bad" : "";
}

function Zone(props: { title: string; note: string; pairs: EnvPair[]; isReset?: boolean; step: number }) {
  if (!props.pairs.length) return null;
  return (
    <section class={`${ZONE}${props.isReset ? " aa-reset" : ""} ${OV_ENTER}`} style={{ "--aa-step": props.step }}>
      <div class="tw:flex tw:items-baseline tw:justify-between tw:gap-3">
        <h2 class="tw:m-0 tw:text-[.95rem] tw:font-semibold">{props.title}</h2>
        <span class={QUIET}>{props.note}</span>
      </div>
      <div class={`${PAIR} tw:text-[.76rem] tw:text-muted`}>
        <span>What Jupyter's menu shows</span>
        <span />
        <span>The environment it starts</span>
      </div>
      {props.pairs.map((pair) => (
        <div key={`${pair.kernel?.name ?? ""}/${pair.env?.path ?? pair.missing}`} class={PAIR}>
          <KernelNode pair={pair} />
          <Wire tone={wireTone(pair)} />
          <EnvNode pair={pair} />
        </div>
      ))}
    </section>
  );
}

function Fix({ fix }: { fix: EnvFix }) {
  return (
    <Boxed tone="warn">
      <p class="tw:font-semibold">{fix.title}</p>
      <p>{fix.why}</p>
      <p class={QUIET}>{fix.where === "cell" ? "Run this in a notebook cell:" : "Run this in a terminal:"}</p>
      <Command text={fix.command} />
    </Boxed>
  );
}

function Numbers({ page }: { page: EnvsPage }) {
  const [maker = "—", ...others] = page.tools;
  return (
    <Strip>
      <Figure label="This page's Python" about={page.executable}>
        {page.python}
      </Figure>
      <Figure
        label="Environments"
        tone={page.lost ? "warn" : ""}
        about={page.lost ? `${page.lost} will be lost` : "all of them stay"}
      >
        {page.environments}
      </Figure>
      <Figure
        label="Kernels"
        tone={page.broken ? "warn" : ""}
        about={page.broken ? `${page.broken} ${page.broken === 1 ? "fails" : "fail"} to start` : "all of them start"}
      >
        {page.kernels}
      </Figure>
      <Figure label="Makes new ones with" about={others.length ? `or ${others.join(", ")}` : "found on this machine"}>
        {maker}
      </Figure>
      <Figure label="New ones go in" about={page.folder_kept === false ? "reset when it stops" : "kept when it stops"}>
        <span class="tw:font-mono tw:text-[1rem]">{page.folder}</span>
      </Figure>
    </Strip>
  );
}

export function Environments({ page }: { page: EnvsPage }) {
  const kept = page.pairs.filter((pair) => pair.kept === true);
  const reset = page.pairs.filter((pair) => pair.kept === false);
  const unknown = page.pairs.filter((pair) => pair.kept === null);
  return (
    <>
      <VerdictPanel verdict={page.verdict} links={[]} />
      <Numbers page={page} />
      <Notes notes={page.notes} />
      <div class={TWO}>
        <div class={STACK}>
          <Zone
            title={`Kept: your ${page.kept_disk}`}
            note={`still there after ${page.reset_when}`}
            pairs={kept}
            step={2}
          />
          <Zone
            title={`Reset when ${page.reset_when}: the ${page.reset_disk}`}
            note="the image's own come back"
            pairs={reset}
            isReset
            step={3}
          />
          <Zone title="On this machine" note="" pairs={unknown} step={2} />
        </div>
        <Panel title="Fixes" step={3}>
          {page.fixes.length ? (
            <div class="tw:flex tw:flex-col tw:gap-2.5">
              {page.fixes.map((fix) => (
                <Fix key={fix.title} fix={fix} />
              ))}
            </div>
          ) : (
            <p class={`${B_NOTE} aa-b-ok`}>Every kernel starts, and every environment you made is kept.</p>
          )}
        </Panel>
      </div>
    </>
  );
}
