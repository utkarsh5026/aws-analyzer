/**
 * A bucket's Archive restore tab, drawn from GET /api/s3/buckets/<bucket>/restore: a folder's archived files, each
 * retrieval speed priced in full (retrieval, requests, the readable copy for the days asked) with its wait, the one
 * picked laid out with the command for one file and the whole script to save, then the files already restored or
 * restoring. The folder, the days and the speed are in the address (prefix=, days=, tier=). Nothing is restored from
 * here: S3 does it when the user runs the commands.
 */

import { Download } from "lucide-preact";
import { useState } from "preact/hooks";
import { api } from "../../api/client";
import {
  type RestorePage,
  type RestoreScript,
  type RestoreTier,
  restoreAddress,
  restoreScriptAddress,
} from "../../api/s3plans";
import { CopyButton } from "../../blocks/actions";
import { Findings } from "../../blocks/Shared";
import { bucketPage, RESTORE_TAB } from "../../lib/bucketPages";
import { humanSize } from "../../lib/progress";
import { CLASS_NAMES, money, restoreStateWords, scriptName } from "../../lib/s3Plans";
import { Icon } from "../Icon";
import { B_NOTE, B_PRE, B_WRAP, GHOST, PLAN, PLAN_NOTE, RUN } from "../look";
import { Waiting } from "../scenes/Scene";
import { useRead } from "../useRead";
import { saveText } from "./saveText";

const PLAN_FORM = [
  "aa-plan-form tw:flex tw:flex-wrap tw:items-end tw:gap-3 tw:py-3.5 tw:px-4 tw:border tw:border-line",
  "tw:rounded-xl tw:bg-surface tw:[&_label]:flex tw:[&_label]:flex-col tw:[&_label]:gap-1",
  "tw:[&_label]:[flex:1_1_260px] tw:[&_label]:min-w-0 tw:[&_label]:text-[.8rem] tw:[&_label]:text-muted",
  "tw:[&_:is(input,select)]:py-[7px] tw:[&_:is(input,select)]:px-2.5 tw:[&_:is(input,select)]:border",
  "tw:[&_:is(input,select)]:border-line-2 tw:[&:is(html_*)_:is(input,select)]:rounded-lg",
  "tw:[&_:is(input,select)]:bg-page tw:[&:is(html_*)_:is(input,select)]:text-ink",
  "tw:[&:is(html_*)_:is(input,select)]:[font:.9rem_var(--mono)] tw:[&_:is(input,select)]:min-w-0",
].join(" ");
const PLAN_TIER = [
  "aa-plan-tier tw:flex tw:flex-col tw:gap-1 tw:py-3.5 tw:px-4 tw:border tw:border-line-2 tw:rounded-xl",
  "tw:bg-surface tw:text-ink tw:no-underline tw:[&:hover:is(a)]:border-accent tw:[&.aa-on]:border-2",
  "tw:[&.aa-on]:border-accent tw:[&.aa-on]:py-[13px] tw:[&.aa-on]:px-[15px] tw:[&.aa-on]:bg-accent-soft",
  "tw:[&.aa-plan-off]:text-muted tw:[&.aa-plan-off]:bg-paper",
].join(" ");
const PLAN_CARD = [
  "aa-plan-card tw:py-3.5 tw:px-4 tw:border tw:border-line tw:rounded-xl tw:bg-surface tw:flex",
  "tw:flex-col tw:gap-2.5 tw:min-w-0",
].join(" ");
const PLAN_TABLE = [
  "aa-plan-table tw:w-full tw:[border-collapse:collapse] tw:text-[.9rem] tw:[&_:is(th,td)]:py-[7px]",
  "tw:[&_:is(th,td)]:px-0 tw:[&_:is(th,td)]:border-b tw:[&_:is(th,td)]:border-b-line",
  "tw:[&_:is(th,td)]:text-left tw:[&_:is(th,td)]:font-normal tw:[&_td:last-child]:text-right",
  "tw:[&_td:last-child]:whitespace-nowrap tw:[&_th]:text-muted tw:[&:is(html_*)_th]:pr-3",
].join(" ");
const PLAN_TOTAL = [
  "aa-plan-total tw:[&:is(html_*)_:is(th,td)]:border-b-0 tw:[&:is(html_*)_:is(th,td)]:font-semibold",
  "tw:[&:is(html_*)_:is(th,td)]:text-ink",
].join(" ");
const PLAN_STATES = [
  "aa-plan-states tw:list-none tw:m-0 tw:p-0 tw:text-[.88rem] tw:max-h-[320px] tw:overflow-auto",
  "tw:[&_li]:flex tw:[&_li]:justify-between tw:[&_li]:gap-3 tw:[&_li]:py-1.5 tw:[&_li]:px-0",
  "tw:[&_li]:border-b tw:[&_li]:border-b-line tw:[&_code]:overflow-hidden tw:[&_code]:text-ellipsis",
  "tw:[&_code]:whitespace-nowrap tw:[&_code]:min-w-0 tw:[&_.aa-plan-restored_span]:text-ok",
  "tw:[&_.aa-plan-restored_span]:font-semibold tw:[&_.aa-plan-restoring_span]:text-warn",
].join(" ");
const PLAN_TWO = [
  "aa-plan-two tw:grid tw:grid-cols-[repeat(auto-fit,minmax(320px,1fr))] tw:gap-4",
  "tw:[align-items:start]",
].join(" ");

const DEFAULT_DAYS = "7";

function Folder({ bucket, args }: { bucket: string; args: Record<string, string> }) {
  const [prefix, setPrefix] = useState(args.prefix ?? "");
  const [days, setDays] = useState(args.days ?? DEFAULT_DAYS);
  const go = (event: Event) => {
    event.preventDefault();
    location.hash = bucketPage(bucket, RESTORE_TAB, { prefix, days, tier: args.tier ?? "" });
  };
  return (
    <form class={PLAN_FORM} onSubmit={go}>
      <label>
        Folder
        <input
          type="text"
          value={prefix}
          placeholder="archive/2024/ (blank: the whole bucket)"
          onInput={(e) => setPrefix(e.currentTarget.value)}
        />
      </label>
      <label class="aa-plan-narrow tw:[.aa-plan-form_&:is(label)]:[flex:0_1_200px]">
        Days readable
        <input type="number" min={1} max={365} value={days} onInput={(e) => setDays(e.currentTarget.value)} />
      </label>
      <button class={RUN} type="submit">
        Plan
      </button>
    </form>
  );
}

function TierCard({ tier, isOn, href }: { tier: RestoreTier; isOn: boolean; href: string }) {
  if (!tier.available) {
    return (
      <div class={`${PLAN_TIER} aa-plan-off`} aria-disabled="true">
        <strong>{tier.tier}</strong>
        <span class="aa-plan-why tw:text-[.85rem]">{tier.why_not}</span>
      </div>
    );
  }
  return (
    <a class={`${PLAN_TIER}${isOn ? " aa-on" : ""}`} href={href} aria-current={isOn ? "true" : undefined}>
      <strong>{tier.tier}</strong>
      <span class="aa-plan-big tw:text-[1.6rem] tw:font-semibold">{money(tier.total_usd)}</span>
      <span>Ready in {tier.wait}</span>
    </a>
  );
}

function CostTable({ tier, page }: { tier: RestoreTier; page: RestorePage }) {
  return (
    <section class={PLAN_CARD}>
      <h3>What {tier.tier} costs, in full</h3>
      <table class={PLAN_TABLE}>
        <tbody>
          <tr>
            <th scope="row">Retrieval</th>
            <td>{humanSize(page.size)} read back</td>
            <td>{money(tier.retrieval_usd)}</td>
          </tr>
          <tr>
            <th scope="row">Requests</th>
            <td>{page.files.toLocaleString("en-US")} restore requests</td>
            <td>{money(tier.requests_usd)}</td>
          </tr>
          <tr>
            <th scope="row">Readable copy</th>
            <td>
              Standard storage for {page.days} days, at ${page.standard_price}/GB-month
            </td>
            <td>{money(tier.copy_usd)}</td>
          </tr>
          <tr class={PLAN_TOTAL}>
            <th scope="row">Total</th>
            <td />
            <td>{money(tier.total_usd)}</td>
          </tr>
        </tbody>
      </table>
      <p class={PLAN_NOTE}>
        us-east-1 list prices, read {page.prices_read}. Downloading afterwards is billed as usual; the archived files
        stay as they are.
      </p>
    </section>
  );
}

function RunThis({
  bucket,
  prefix,
  tier,
  page,
}: {
  bucket: string;
  prefix: string;
  tier: RestoreTier;
  page: RestorePage;
}) {
  const [saying, setSaying] = useState("");
  const save = async () => {
    setSaying("Writing the script…");
    try {
      const script = await api<RestoreScript>(restoreScriptAddress(bucket, prefix, tier.tier, page.days));
      saveText(scriptName(script.name), script.text);
      setSaying("");
    } catch (problem) {
      setSaying(problem instanceof Error ? problem.message : String(problem));
    }
  };
  return (
    <section class={PLAN_CARD}>
      <h3>Run this</h3>
      <div class={B_PRE}>
        <CopyButton text={tier.sample_command} />
        <pre class={B_WRAP}>{tier.sample_command}</pre>
      </div>
      <p class={PLAN_NOTE}>
        That's one file. The script has a line for each of the {page.files.toLocaleString("en-US")} archived files; over
        a thousand, S3 Batch Operations can run them for you.
      </p>
      <button class={GHOST} type="button" onClick={save}>
        <Icon of={Download} />
        Save the script
      </button>
      {saying ? <p class={PLAN_NOTE}>{saying}</p> : null}
    </section>
  );
}

function States({ page }: { page: RestorePage }) {
  if (!page.states.length) return null;
  const others = page.files - page.states_checked;
  return (
    <section class={PLAN_CARD}>
      <h3>
        Where they are: {page.restored} readable, {page.restoring} restoring
      </h3>
      <ul class={PLAN_STATES}>
        {page.states.map((state) => (
          <li key={state.key} class={`aa-plan-${state.state}`}>
            <code>{state.key}</code>
            <span>{restoreStateWords(state.state, state.until)}</span>
          </li>
        ))}
      </ul>
      {others > 0 ? (
        <p class={PLAN_NOTE}>
          The first {page.states_checked} checked; {others.toLocaleString("en-US")} more not looked at.
        </p>
      ) : null}
    </section>
  );
}

function Plan({ bucket, args, page }: { bucket: string; args: Record<string, string>; page: RestorePage }) {
  const prefix = args.prefix ?? "";
  const picked =
    page.tiers.find((tier) => tier.tier === args.tier && tier.available) ??
    page.tiers.find((tier) => tier.tier === page.cheapest);
  const classes = page.classes.map((share) => CLASS_NAMES[share.storage_class] ?? share.storage_class).join(" and ");
  if (!page.files || !picked) {
    return <Findings block={{ kind: "findings", items: page.findings, empty: "Nothing here is archived." }} />;
  }
  const hrefOf = (tier: string) => bucketPage(bucket, RESTORE_TAB, { prefix, days: String(page.days), tier });
  return (
    <>
      <h2 class="aa-plan-title tw:mt-1 tw:mx-0 tw:mb-0 tw:text-[1.2rem] tw:font-semibold tw:leading-[1.4]">
        {page.files.toLocaleString("en-US")} archived files, {humanSize(page.size)}, in {classes}. Pick how fast you
        need them.
      </h2>
      <p class={PLAN_NOTE}>
        They can't be opened or downloaded until restored. A restore makes a readable copy for {page.days} days.
      </p>
      <div class="aa-plan-tiers tw:grid tw:grid-cols-[repeat(auto-fit,minmax(200px,1fr))] tw:gap-3">
        {page.tiers.map((tier) => (
          <TierCard key={tier.tier} tier={tier} isOn={tier.tier === picked.tier} href={hrefOf(tier.tier)} />
        ))}
      </div>
      <div class={PLAN_TWO}>
        <CostTable tier={picked} page={page} />
        <RunThis bucket={bucket} prefix={prefix} tier={picked} page={page} />
      </div>
      <Findings block={{ kind: "findings", items: page.findings, empty: "" }} />
      <States page={page} />
    </>
  );
}

export function RestoreTab({ bucket, args }: { bucket: string; args: Record<string, string> }) {
  const days = Number(args.days ?? DEFAULT_DAYS) || Number(DEFAULT_DAYS);
  const read = useRead<RestorePage>(restoreAddress(bucket, args.prefix ?? "", days));
  return (
    <div class={PLAN}>
      <Folder key={`${args.prefix}|${args.days}`} bucket={bucket} args={args} />
      {read.reading ? <Waiting service="s3">Listing the folder and pricing each speed…</Waiting> : null}
      {read.error ? <p class={`${B_NOTE} aa-b-warn`}>{read.error}</p> : null}
      {read.data ? <Plan bucket={bucket} args={args} page={read.data} /> : null}
    </div>
  );
}
