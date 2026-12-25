/**
 * The network check under the Settings tab's Network group, for a function in a VPC: whether each of its subnets can
 * get out (GET /api/lambda_functions/functions/<name>/network, read only when the tab shows it, worked out by
 * lambda_functions/analysis/network.py). It opens with the verdict, then a line per subnet: its zone, what its traffic
 * to the internet goes through, a pill for its state (gets out, can't get out, pays the NAT gateway, private only), what
 * that means for the function's runs and the command that fixes it; then what it reaches privately and whether its
 * security groups let HTTPS out. A call that can't get out waits until the timeout, so a subnet with no way out shows
 * up as runs that hang now and then.
 */

import { Network } from "lucide-preact";
import type { NetworkPage, SubnetPath } from "../../api/function";
import { CopyButton } from "../../blocks/actions";
import { LAMBDA } from "../../lib/pages";
import { CodeText } from "../Coloured";
import { Icon } from "../Icon";
import { PILL, QUIET, STATUS } from "../look";
import { SmallTrouble } from "../nim/Said";
import { useRead } from "../useRead";

const STATE_WORDS: Record<SubnetPath["state"], string> = {
  ok: "gets out",
  broken: "can't get out",
  costly: "pays the NAT for S3",
  private: "endpoints only",
  unknown: "not known",
};

const BOX = [
  "aa-net tw:flex tw:flex-col tw:gap-2.5 tw:mt-1 tw:mb-3 tw:py-3 tw:px-3.5 tw:border tw:border-line tw:rounded-[10px]",
  "tw:bg-paper",
].join(" ");
const HEAD = [
  "aa-net-head tw:flex tw:items-start tw:gap-2.5 tw:m-0 tw:text-[.88rem] tw:leading-normal",
  "tw:[&_svg]:shrink-0 tw:[&_svg]:mt-0.5 tw:[&_svg]:text-muted tw:[&.aa-tone-bad_svg]:text-bad",
  "tw:[&.aa-tone-warn_svg]:text-warn tw:[&.aa-tone-ok_svg]:text-ok",
].join(" ");
const SUBNET = [
  "aa-net-subnet tw:grid tw:grid-cols-[minmax(0,210px)_minmax(0,1fr)] tw:gap-x-4 tw:gap-y-1 tw:py-2.5",
  "tw:border-t tw:border-line tw:text-[.84rem]",
].join(" ");
const WHERE = "aa-net-where tw:flex tw:flex-col tw:gap-0.5 tw:min-w-0 tw:[overflow-wrap:anywhere]";
const SAYS = "aa-net-says tw:m-0 tw:text-muted tw:leading-normal";
const COMMAND = [
  "aa-net-command tw:flex tw:items-center tw:gap-2 tw:py-1 tw:pl-2.5 tw:pr-1 tw:border tw:border-line",
  "tw:rounded-lg tw:bg-surface tw:min-w-0",
].join(" ");
const COMMAND_TEXT = "tw:flex-1 tw:min-w-0 tw:overflow-x-auto tw:whitespace-nowrap tw:font-mono tw:text-[.76rem]";
const SERVICES = "aa-net-services tw:flex tw:flex-wrap tw:items-center tw:gap-1.5 tw:text-[.82rem] tw:text-muted";
const SERVICE = "tw:py-px tw:px-2 tw:rounded-full tw:font-mono tw:text-[.74rem] tw:bg-paper-2 tw:text-ink";

function Command({ text }: { text: string }) {
  if (!text) return null;
  return (
    <div class={COMMAND}>
      <code class={COMMAND_TEXT}>
        <CodeText text={text} />
      </code>
      <CopyButton text={text} />
    </div>
  );
}

function Subnet({ path }: { path: SubnetPath }) {
  const free = path.free_ips === null ? "" : ` · ${path.free_ips.toLocaleString()} addresses free`;
  return (
    <div class={SUBNET} data-subnet={path.subnet}>
      <div class={WHERE}>
        <code class="tw:font-mono tw:text-[.8rem] tw:text-ink">{path.subnet}</code>
        <span class="tw:text-muted tw:text-[.78rem]">{`${path.zone || "zone not known"}${free}`}</span>
      </div>
      <div class="tw:flex tw:flex-col tw:gap-1.5 tw:min-w-0">
        <span class="tw:flex tw:flex-wrap tw:items-center tw:gap-2">
          <span class={`${PILL}${path.tone ? ` aa-tone-${path.tone}` : ""}`}>{STATE_WORDS[path.state]}</span>
          <span class="tw:text-ink">{`through ${path.way_out}`}</span>
        </span>
        <p class={SAYS}>{path.says}</p>
        <Command text={path.fix} />
      </div>
    </div>
  );
}

/** The network check of `name`, a function in a VPC. */
export function NetworkCheck({ name }: { name: string }) {
  const read = useRead<NetworkPage>(`api/${LAMBDA}/functions/${encodeURIComponent(name)}/network`);
  const check = read.data?.check;
  if (read.error) return <SmallTrouble class={STATUS}>{`Couldn't check its network: ${read.error}`}</SmallTrouble>;
  if (!check) return read.reading ? <p class={QUIET}>Checking where each subnet's traffic goes…</p> : null;
  const tone = check.verdict.tone ? ` aa-tone-${check.verdict.tone}` : "";
  return (
    <section class={BOX} aria-label="Network check">
      <p class={`${HEAD}${tone}`}>
        <Icon of={Network} />
        <span>
          <b>{check.verdict.headline}.</b> <span class="tw:text-muted">{check.verdict.detail}</span>
        </span>
      </p>
      <div>
        {check.subnets.map((path) => (
          <Subnet key={path.subnet} path={path} />
        ))}
      </div>
      <div class="tw:flex tw:flex-col tw:gap-1.5 tw:border-t tw:border-line tw:pt-2.5">
        <p class={SAYS}>{check.egress_tone === "bad" ? <b class="tw:text-bad">{check.egress}</b> : check.egress}</p>
        <Command text={check.egress_fix} />
        <span class={SERVICES}>
          {check.endpoints.length ? "Reaches privately, through the VPC's endpoints:" : "The VPC has no endpoints."}
          {check.endpoints.map((service) => (
            <span key={service} class={SERVICE}>
              {service}
            </span>
          ))}
        </span>
      </div>
      <p class={`${QUIET} tw:m-0`}>
        Read just now from the VPC's subnets, route tables, NAT gateways, endpoints and security groups. Nothing was
        changed: each fix is a command to copy.
      </p>
    </section>
  );
}
