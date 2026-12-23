/**
 * The first question, when neither --region nor boto3 says which region to read: which one the account's things are
 * in. Almost nothing can be read without it, so it stands in place of the page the address names, which opens once a
 * region is picked. The pick holds for as long as the server runs.
 */

import { useState } from "preact/hooks";
import { api } from "../api/client";
import { catalog } from "../state";
import { STATUS } from "./look";
import { Nothing } from "./nim/Said";
import { RegionPicker } from "./RegionPicker";

const GATE = "aa-region-gate tw:max-w-[34rem] tw:mx-auto tw:pt-[8vh]";
const HINT = "tw:mt-5 tw:text-muted tw:text-[.84rem]";

export function RegionGate() {
  const [picking, setPicking] = useState("");
  const [problem, setProblem] = useState("");

  const pick = async (code: string) => {
    setPicking(code);
    setProblem("");
    try {
      const { region } = await api<{ region: string }>("api/region", { region: code });
      if (catalog.value) catalog.value = { ...catalog.value, region };
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
      setPicking("");
    }
  };

  return (
    <section class={GATE}>
      <Nothing mood="asking">
        <h1 class="tw:text-[1.6rem] tw:m-0">Which region is your stuff in?</h1>
        <p class="tw:text-muted tw:mt-2 tw:mb-5">
          AWS keeps most things in one region. If you're not sure, it's the one shown at the top right of the AWS
          console.
        </p>
        <div class="tw:text-left tw:inline-block">
          <RegionPicker label="Region" id="gate" value={picking} yours="" onPick={pick} disabled={Boolean(picking)} />
        </div>
        {problem ? (
          <p class={`${STATUS} aa-bad`} role="alert">
            {problem}
          </p>
        ) : null}
        <p class={HINT}>
          To skip this next time, start it with <code>aws-analyzer serve --region us-east-1</code>, or set{" "}
          <code>AWS_DEFAULT_REGION</code>.
        </p>
      </Nothing>
    </section>
  );
}
