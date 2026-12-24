/**
 * Bedrock's Models page (#/bedrock_kb/models?q=claude): the models by company with every way to call each (ModelList,
 * loaded with import() the first time it opens, so the first load has no company logos).
 */

import { ArrowRight } from "lucide-preact";
import { useEffect, useState } from "preact/hooks";
import type { Service } from "../../api/types";
import { BEDROCK_CHAT, MODELS_PAGE } from "../../lib/bedrock";
import { FILTER_ARG, routeFor } from "../../lib/route";
import { Icon } from "../Icon";
import { HEAD, STATUS } from "../look";
import { BedrockTabs } from "./BedrockTabs";

type ModelListModule = typeof import("../chat/ModelList");

export function ModelsPage({ args }: { service: Service; args: Record<string, string> }) {
  const [list, setList] = useState<ModelListModule["default"] | null>(null);
  useEffect(() => {
    import("../chat/ModelList").then((module) => setList(() => module.default));
  }, []);
  const ModelList = list;
  const query = args[FILTER_ARG] ?? args.match ?? "";
  return (
    <>
      <BedrockTabs on={MODELS_PAGE} />
      <div class={`${HEAD} tw:pt-8 tw:mb-3`}>
        <h1>Models</h1>
        <p class="tw:m-0 tw:text-muted">
          The models you can chat with here, and what each way to call one costs.{" "}
          <a class="tw:inline-flex tw:items-center tw:gap-1" href={routeFor(BEDROCK_CHAT, "inference_profiles")}>
            Every inference profile
            <Icon of={ArrowRight} alone size={13} />
          </a>
        </p>
      </div>
      {ModelList ? <ModelList key={query} query={query} /> : <p class={STATUS}>Loading…</p>}
    </>
  );
}
