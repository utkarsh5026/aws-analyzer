/**
 * Can it connect? (`#/vpc/connect?source=...&to=...&run=1`): something in a VPC (a Lambda function, a notebook, an
 * instance, a subnet, a security group) and where it should reach (the internet, an AWS service, an address), then
 * the answer from GET /api/vpc/reach and the way out of each of its subnets, a line per step (security group, network
 * ACL, route, NAT or internet gateway, endpoint), the one that stops it marked with the command that fixes it. Nothing
 * sends a packet: the path is worked out from what EC2 describes.
 */

import type { LucideIcon } from "lucide-preact";
import {
  ArrowRightLeft,
  Ban,
  CircleCheck,
  CircleHelp,
  Cloud,
  Globe,
  KeyRound,
  ListChecks,
  Network,
  Plug,
  Route,
  Shield,
  Target,
} from "lucide-preact";
import { useState } from "preact/hooks";
import type { Service } from "../../api/types";
import {
  type ReachPage,
  type ReachPath,
  type ReachStep,
  reachAddress,
  SOURCES_ADDRESS,
  type SourcesPage,
  type StepVerdict,
} from "../../api/vpc";
import { CopyButton } from "../../blocks/actions";
import { Findings } from "../../blocks/Shared";
import { unreadWords } from "../../lib/s3Plans";
import {
  ANYWHERE,
  answerLabel,
  connectPage,
  DESTINATION_PICKS,
  opensFirst,
  pathsInOrder,
  pathTitle,
  verdictWords,
} from "../../lib/vpc";
import { Icon } from "../Icon";
import { B_NOTE, B_PRE, CHIP, HEAD, LOADING, PLAN, PLAN_NOTE, RUN } from "../look";
import { useRead } from "../useRead";

const FORM = [
  "aa-vpc-form tw:flex tw:flex-wrap tw:items-end tw:gap-3 tw:py-3.5 tw:px-4 tw:border tw:border-line",
  "tw:rounded-xl tw:bg-surface tw:[&_label]:flex tw:[&_label]:flex-col tw:[&_label]:gap-1",
  "tw:[&_label]:[flex:1_1_260px] tw:[&_label]:min-w-0 tw:[&_label]:text-[.8rem] tw:[&_label]:text-muted",
  "tw:[&_input]:py-[7px] tw:[&_input]:px-2.5 tw:[&_input]:border tw:[&_input]:border-line-2",
  "tw:[&:is(html_*)_input]:rounded-lg tw:[&_input]:bg-page tw:[&:is(html_*)_input]:text-ink",
  "tw:[&:is(html_*)_input]:[font:.9rem_var(--mono)] tw:[&_input]:min-w-0",
].join(" ");
const PICKS = "aa-vpc-picks tw:m-0 tw:p-0 tw:border-0 tw:min-w-0 tw:flex tw:flex-wrap tw:gap-1.5 tw:basis-full";
const ANSWER = [
  "aa-vpc-answer tw:py-4 tw:px-4.5 tw:rounded-xl tw:border tw:border-line tw:bg-surface tw:[&_h2]:mt-1",
  "tw:[&_h2]:mx-0 tw:[&_h2]:mb-1.5 tw:[&_h2]:text-[1.2rem] tw:[&_h2]:font-semibold tw:[&_h2]:leading-[1.4]",
  "tw:[&.aa-tone-bad]:border-bad tw:[&.aa-tone-bad]:bg-bad-soft tw:[&.aa-tone-warn]:border-warn",
  "tw:[&.aa-tone-warn]:bg-warn-soft",
].join(" ");
const ANSWER_LABEL = [
  "aa-vpc-label tw:text-[.75rem] tw:font-semibold tw:[letter-spacing:.05em] tw:uppercase tw:text-muted",
  "tw:[.aa-tone-bad_&]:text-bad tw:[.aa-tone-warn_&]:text-warn tw:[.aa-tone-ok_&]:text-ok",
].join(" ");
const PATH = [
  "aa-vpc-path tw:border tw:border-line tw:rounded-xl tw:bg-surface tw:overflow-hidden",
  "tw:[&_>_summary]:flex tw:[&_>_summary]:items-center tw:[&_>_summary]:gap-2.5 tw:[&_>_summary]:py-2.5",
  "tw:[&_>_summary]:px-4 tw:[&_>_summary]:cursor-pointer tw:[&_>_summary]:font-semibold",
].join(" ");
const STEPS = "aa-vpc-steps tw:list-none tw:m-0 tw:p-0 tw:border-t tw:border-t-line";
const STEP = [
  "aa-vpc-step tw:grid tw:grid-cols-[28px_minmax(0,1fr)_auto] tw:gap-3 tw:py-2.5 tw:px-4 tw:border-b",
  "tw:border-b-line tw:[align-items:start] tw:last:border-b-0 tw:[&_p]:mt-0.5 tw:[&_p]:mx-0 tw:[&_p]:mb-0",
  "tw:[&_p]:text-[.9rem] tw:[&_p]:text-muted tw:[&.aa-vpc-blocked]:bg-bad-soft",
].join(" ");
const STEP_MARK = [
  "aa-vpc-mark tw:w-6.5 tw:h-6.5 tw:rounded-[50%] tw:flex tw:items-center tw:justify-center tw:bg-paper-2",
  "tw:text-muted tw:[.aa-vpc-blocked_&]:bg-bad tw:[.aa-vpc-blocked_&]:text-surface",
].join(" ");
const VERDICT = [
  "aa-vpc-verdict tw:inline-flex tw:items-center tw:gap-1 tw:text-[.82rem] tw:whitespace-nowrap",
  "tw:[&.aa-vpc-ok]:text-ok tw:[&.aa-vpc-blocked]:text-bad tw:[&.aa-vpc-blocked]:font-semibold",
  "tw:[&.aa-vpc-unknown]:text-warn",
].join(" ");
const PATH_STATE = "aa-vpc-state tw:ml-auto tw:font-normal";

const STEP_ICONS: Record<string, LucideIcon> = {
  "Security group": Shield,
  "Destination's security group": Shield,
  "Endpoint's security group": Shield,
  "Network ACL": ListChecks,
  Route: Route,
  "NAT gateway's route": Route,
  "NAT gateway": ArrowRightLeft,
  "Internet gateway": Globe,
  "Gateway endpoint": Plug,
  "Interface endpoint": Plug,
  "Private DNS": KeyRound,
  "SageMaker internet access": Cloud,
  Subnet: Network,
  Destination: Target,
};
const VERDICT_ICONS: Record<StepVerdict, LucideIcon> = { ok: CircleCheck, blocked: Ban, unknown: CircleHelp };

function Ask({ args }: { args: Record<string, string> }) {
  const [source, setSource] = useState(args.source ?? "");
  const [to, setTo] = useState(args.to ?? ANYWHERE);
  const choices = useRead<SourcesPage>(SOURCES_ADDRESS);
  const go = (event: Event) => {
    event.preventDefault();
    location.hash = connectPage(source.trim(), to.trim() || ANYWHERE);
  };
  return (
    <form class={FORM} onSubmit={go}>
      <label>
        From
        <input
          type="text"
          value={source}
          list="aa-vpc-sources"
          placeholder="lambda:orders-etl, i-0abc..., subnet-0abc..., a notebook's name"
          onInput={(e) => setSource(e.currentTarget.value)}
          required
        />
        <datalist id="aa-vpc-sources">
          {(choices.data?.sources ?? []).map((choice) => (
            <option key={choice.ref} value={choice.ref} />
          ))}
        </datalist>
      </label>
      <label>
        To
        <input
          type="text"
          value={to}
          placeholder="internet, s3, pypi.org, 10.0.3.15:5432"
          onInput={(e) => setTo(e.currentTarget.value)}
        />
      </label>
      <button class={RUN} type="submit">
        Check
      </button>
      <fieldset class={PICKS} aria-label="Common destinations">
        {DESTINATION_PICKS.map(([value, words]) => (
          <button key={value} type="button" class={CHIP} aria-pressed={to === value} onClick={() => setTo(value)}>
            {words}
          </button>
        ))}
      </fieldset>
    </form>
  );
}

function Step({ step }: { step: ReachStep }) {
  return (
    <li class={`${STEP} aa-vpc-${step.verdict}`}>
      <span class={STEP_MARK} aria-hidden="true">
        <Icon of={STEP_ICONS[step.kind] ?? Network} alone />
      </span>
      <div>
        <strong>{step.kind}</strong> {step.resource ? <code>{step.resource}</code> : null}
        <p>{step.says}</p>
        {step.verdict === "blocked" && step.fix ? (
          <div class={B_PRE}>
            <CopyButton text={step.fix} />
            <pre>{step.fix}</pre>
          </div>
        ) : null}
      </div>
      <span class={`${VERDICT} aa-vpc-${step.verdict}`}>
        <Icon of={VERDICT_ICONS[step.verdict]} />
        {verdictWords(step.verdict)}
      </span>
    </li>
  );
}

function Path({ path, count }: { path: ReachPath; count: number }) {
  return (
    <details class={PATH} open={opensFirst(path, count)}>
      <summary>
        <Icon of={Network} />
        {pathTitle(path)}
        <span class={`${VERDICT} ${PATH_STATE} aa-vpc-${path.verdict}`}>
          <Icon of={VERDICT_ICONS[path.verdict]} />
          {path.verdict === "ok" ? `Gets through (${path.via})` : verdictWords(path.verdict)}
        </span>
      </summary>
      <ol class={STEPS}>
        {path.steps.map((step, place) => (
          <Step key={`${place}-${step.kind}`} step={step} />
        ))}
      </ol>
    </details>
  );
}

function Report({ page }: { page: ReachPage }) {
  const paths = pathsInOrder(page.paths);
  return (
    <>
      <section class={`${ANSWER} aa-tone-${page.tone}`} aria-live="polite">
        <span class={ANSWER_LABEL}>{answerLabel(page.answer)}</span>
        <h2>{page.headline}</h2>
        {page.detail ? <p class={PLAN_NOTE}>{page.detail}</p> : null}
        <p class={PLAN_NOTE}>
          {page.source_label} → {page.destination}
          {page.port ? ` on port ${page.port}` : ""}
          {page.vpc_id ? (
            <>
              {" "}
              in <code>{page.vpc_id}</code>
            </>
          ) : null}
        </p>
      </section>
      {paths.map((path) => (
        <Path key={path.subnet_id || path.via} path={path} count={paths.length} />
      ))}
      <Findings block={{ kind: "findings", items: page.findings, empty: "" }} />
      <p class={PLAN_NOTE}>
        Worked out from what EC2 describes: no packet is sent. The same in a notebook: <code>{page.call}</code>
        {unreadWords(page.errors)}
      </p>
    </>
  );
}

export function ConnectPage({ args }: { service: Service; args: Record<string, string> }) {
  const shouldRun = args.run === "1" && Boolean(args.source);
  const read = useRead<ReachPage>(shouldRun ? reachAddress(args.source ?? "", args.to || ANYWHERE) : null);
  return (
    <div class={PLAN}>
      <div class={HEAD}>
        <h1>Can it connect?</h1>
        <p class={PLAN_NOTE}>
          Follows a connection out of each subnet it could start from: security groups, network ACLs, routes, NAT and
          endpoints, and says which one stops it.
        </p>
      </div>
      <Ask key={JSON.stringify(args)} args={args} />
      {read.reading ? <p class={LOADING}>Reading the VPC's routes, gateways, endpoints and firewalls…</p> : null}
      {read.error ? <p class={`${B_NOTE} aa-b-warn`}>{read.error}</p> : null}
      {read.data ? <Report page={read.data} /> : null}
    </div>
  );
}
