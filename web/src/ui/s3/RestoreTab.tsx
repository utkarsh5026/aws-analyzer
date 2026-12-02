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
import { useRead } from "../useRead";
import { saveText } from "./saveText";

const DEFAULT_DAYS = "7";

function Folder({ bucket, args }: { bucket: string; args: Record<string, string> }) {
  const [prefix, setPrefix] = useState(args.prefix ?? "");
  const [days, setDays] = useState(args.days ?? DEFAULT_DAYS);
  const go = (event: Event) => {
    event.preventDefault();
    location.hash = bucketPage(bucket, RESTORE_TAB, { prefix, days, tier: args.tier ?? "" });
  };
  return (
    <form class="aa-plan-form" onSubmit={go}>
      <label>
        Folder
        <input
          type="text"
          value={prefix}
          placeholder="archive/2024/ (blank: the whole bucket)"
          onInput={(e) => setPrefix(e.currentTarget.value)}
        />
      </label>
      <label class="aa-plan-narrow">
        Days readable
        <input type="number" min={1} max={365} value={days} onInput={(e) => setDays(e.currentTarget.value)} />
      </label>
      <button class="aa-run" type="submit">
        Plan
      </button>
    </form>
  );
}

function TierCard({ tier, isOn, href }: { tier: RestoreTier; isOn: boolean; href: string }) {
  if (!tier.available) {
    return (
      <div class="aa-plan-tier aa-plan-off" aria-disabled="true">
        <strong>{tier.tier}</strong>
        <span class="aa-plan-why">{tier.why_not}</span>
      </div>
    );
  }
  return (
    <a class={`aa-plan-tier${isOn ? " aa-on" : ""}`} href={href} aria-current={isOn ? "true" : undefined}>
      <strong>{tier.tier}</strong>
      <span class="aa-plan-big">{money(tier.total_usd)}</span>
      <span>Ready in {tier.wait}</span>
    </a>
  );
}

function CostTable({ tier, page }: { tier: RestoreTier; page: RestorePage }) {
  return (
    <section class="aa-plan-card">
      <h3>What {tier.tier} costs, in full</h3>
      <table class="aa-plan-table">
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
          <tr class="aa-plan-total">
            <th scope="row">Total</th>
            <td />
            <td>{money(tier.total_usd)}</td>
          </tr>
        </tbody>
      </table>
      <p class="aa-plan-note">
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
    <section class="aa-plan-card">
      <h3>Run this</h3>
      <div class="aa-b-pre">
        <CopyButton text={tier.sample_command} />
        <pre class="aa-b-wrap">{tier.sample_command}</pre>
      </div>
      <p class="aa-plan-note">
        That's one file. The script has a line for each of the {page.files.toLocaleString("en-US")} archived files; over
        a thousand, S3 Batch Operations can run them for you.
      </p>
      <button class="aa-ghost" type="button" onClick={save}>
        <Icon of={Download} />
        Save the script
      </button>
      {saying ? <p class="aa-plan-note">{saying}</p> : null}
    </section>
  );
}

function States({ page }: { page: RestorePage }) {
  if (!page.states.length) return null;
  const others = page.files - page.states_checked;
  return (
    <section class="aa-plan-card">
      <h3>
        Where they are: {page.restored} readable, {page.restoring} restoring
      </h3>
      <ul class="aa-plan-states">
        {page.states.map((state) => (
          <li key={state.key} class={`aa-plan-${state.state}`}>
            <code>{state.key}</code>
            <span>{restoreStateWords(state.state, state.until)}</span>
          </li>
        ))}
      </ul>
      {others > 0 ? (
        <p class="aa-plan-note">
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
      <h2 class="aa-plan-title">
        {page.files.toLocaleString("en-US")} archived files, {humanSize(page.size)}, in {classes}. Pick how fast you
        need them.
      </h2>
      <p class="aa-plan-note">
        They can't be opened or downloaded until restored. A restore makes a readable copy for {page.days} days.
      </p>
      <div class="aa-plan-tiers">
        {page.tiers.map((tier) => (
          <TierCard key={tier.tier} tier={tier} isOn={tier.tier === picked.tier} href={hrefOf(tier.tier)} />
        ))}
      </div>
      <div class="aa-plan-two">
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
    <div class="aa-plan">
      <Folder key={`${args.prefix}|${args.days}`} bucket={bucket} args={args} />
      {read.reading ? <p class="aa-loading">Listing the folder and pricing each speed…</p> : null}
      {read.error ? <p class="aa-b-note aa-b-warn">{read.error}</p> : null}
      {read.data ? <Plan bucket={bucket} args={args} page={read.data} /> : null}
    </div>
  );
}
